// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { CollaborationService, defaultSelection, isBefore, isBeforeOrEqual, isEmptyRange, positionsEqual,
  startOf, endOf } from './collaboration.service';

describe('CollaborationService', () => {
  const collab = new CollaborationService();

  it('serializes the placeholder selection without throwing', () => {
    const dto = collab.toSelectionsDTO([defaultSelection()]);
    expect(dto).toEqual([{ s: { l: 1, c: 1 }, e: { l: 1, c: 1 }, r: false }]);
  });

  it('tolerates a selection object lacking getDirection', () => {
    const bare: any = { startLineNumber: 2, startColumn: 3, endLineNumber: 4, endColumn: 5 };
    expect(() => collab.toSelectionsDTO([bare])).not.toThrow();
  });

  it('tells a remote cursor from a remote selection on plain ranges', () => {
    const cursor = collab.toRange({ s: { l: 3, c: 7 }, e: { l: 3, c: 7 } });
    const selection = collab.toRange({ s: { l: 3, c: 2 }, e: { l: 3, c: 7 } });
    expect(isEmptyRange(cursor)).toBeTrue();
    expect(isEmptyRange(selection)).toBeFalse();
  });

  it('compares plain positions by line, then column', () => {
    const range = collab.toRange({ s: { l: 2, c: 4 }, e: { l: 5, c: 1 } });
    expect(startOf(range)).toEqual({ lineNumber: 2, column: 4 });
    expect(endOf(range)).toEqual({ lineNumber: 5, column: 1 });
    expect(isBefore({ lineNumber: 2, column: 9 }, { lineNumber: 3, column: 1 })).toBeTrue();
    expect(isBefore({ lineNumber: 3, column: 1 }, { lineNumber: 3, column: 1 })).toBeFalse();
    expect(isBeforeOrEqual({ lineNumber: 3, column: 1 }, { lineNumber: 3, column: 1 })).toBeTrue();
    expect(positionsEqual({ lineNumber: 3, column: 2 }, { lineNumber: 3, column: 1 })).toBeFalse();
  });

  it('transforms a remote edit with no begin positions against plain ranges', () => {
    const local = new CollaborationService();
    const doc = local.toDocumentChange({
      c: [{ r: { s: { l: 1, c: 1 }, e: { l: 1, c: 1 } }, t: 'x' }],
      t: Date.now(), u: {}, p: [], b: Date.now(),
    });
    expect(() => local.applyTransformations(doc, 'remote-user', { start: 0, set: false })).not.toThrow();
  });

  describe('with a concurrent local edit logged', () => {
    const remote = (line: number, col: number) => ({
      changes: [{ range: { startLineNumber: line, startColumn: col, endLineNumber: line, endColumn: col }, text: 'Y' }],
      timestamp: Date.now(), userTimestamps: {}, beginPositions: [{ lineNumber: line, column: col }], beginTime: Date.now(),
    } as any);
    const logLocal = (svc: CollaborationService, text: string) => svc.storeTransformationLog([{
      changes: [{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }, text }],
      timestamp: Date.now(), userTimestamps: {}, beginPositions: [{ lineNumber: 1, column: 1 } as any], beginTime: Date.now() - 5,
    } as any], 'local-user-id');

    it('logs the replaced range and the net line change', () => {
      const svc = new CollaborationService();
      logLocal(svc, 'a\nb');
      expect(svc.appliedEditsLog[0].range).toEqual(
        { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 } as any);
      expect(svc.appliedEditsLog[0].lineDelta).toBe(1);
    });

    it('shifts a remote edit later on the same line by the inserted text', () => {
      const svc = new CollaborationService();
      logLocal(svc, 'abc');
      const [change] = svc.applyTransformations(remote(1, 5), 'remote-user-id', { start: 0, set: false });
      expect(change.range).toEqual({ startLineNumber: 1, startColumn: 8, endLineNumber: 1, endColumn: 8 } as any);
    });

    it('moves a remote edit up when lines before it were deleted', () => {
      const svc = new CollaborationService();
      svc.storeTransformationLog([{
        changes: [{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 3, endColumn: 1 }, text: '' }],
        timestamp: Date.now(), userTimestamps: {}, beginPositions: [{ lineNumber: 1, column: 1 } as any], beginTime: Date.now() - 5,
      } as any], 'local-user-id');
      expect(svc.appliedEditsLog[0].lineDelta).toBe(-2);
      const [change] = svc.applyTransformations(remote(5, 3), 'remote-user-id', { start: 0, set: false });
      expect(change.range).toEqual({ startLineNumber: 3, startColumn: 3, endLineNumber: 3, endColumn: 3 } as any);
    });

    it('shifts a remote edit left when text before it on the line was replaced by shorter text', () => {
      const svc = new CollaborationService();
      svc.storeTransformationLog([{
        changes: [{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 4 }, text: 'Z' }],
        timestamp: Date.now(), userTimestamps: {}, beginPositions: [{ lineNumber: 1, column: 1 } as any], beginTime: Date.now() - 5,
      } as any], 'local-user-id');
      const [change] = svc.applyTransformations(remote(1, 6), 'remote-user-id', { start: 0, set: false });
      expect(change.range).toEqual({ startLineNumber: 1, startColumn: 4, endLineNumber: 1, endColumn: 4 } as any);
    });

    it('moves a remote edit down when a newline was inserted before it', () => {
      const svc = new CollaborationService();
      logLocal(svc, 'a\nb');
      const [change] = svc.applyTransformations(remote(1, 5), 'remote-user-id', { start: 0, set: false });
      expect(change.range).toEqual({ startLineNumber: 2, startColumn: 6, endLineNumber: 2, endColumn: 6 } as any);
    });
  });
});
