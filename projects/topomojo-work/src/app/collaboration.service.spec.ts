// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { CollaborationService, defaultSelection, isBefore, isEmptyRange, positionsEqual,
  startOf, endOf } from './collaboration.service';

describe('CollaborationService', () => {
  const collab = new CollaborationService();

  /**
   * Verifies: the placeholder selection serializes to a line 1, column 1 cursor DTO that is not right-to-left.
   * Interacts with: CollaborationService.toSelectionsDTO, defaultSelection.
   * Data: the default selection.
   */
  it('serializes the placeholder selection without throwing', () => {
    const dto = collab.toSelectionsDTO([defaultSelection()]);
    expect(dto).toEqual([{ s: { l: 1, c: 1 }, e: { l: 1, c: 1 }, r: false }]);
  });

  /**
   * Verifies: a plain selection object without getDirection serializes without throwing.
   * Interacts with: CollaborationService.toSelectionsDTO.
   * Data: a bare range 2:3-4:5 with no methods.
   */
  it('tolerates a selection object lacking getDirection', () => {
    const bare: any = { startLineNumber: 2, startColumn: 3, endLineNumber: 4, endColumn: 5 };
    expect(() => collab.toSelectionsDTO([bare])).not.toThrow();
  });

  /**
   * Verifies: ranges built from DTOs are told apart as an empty cursor or a non-empty selection.
   * Interacts with: CollaborationService.toRange, isEmptyRange.
   * Data: a cursor at 3:7 and a selection 3:2-3:7.
   */
  it('tells a remote cursor from a remote selection on plain ranges', () => {
    const cursor = collab.toRange({ s: { l: 3, c: 7 }, e: { l: 3, c: 7 } });
    const selection = collab.toRange({ s: { l: 3, c: 2 }, e: { l: 3, c: 7 } });
    expect(isEmptyRange(cursor)).toBe(true);
    expect(isEmptyRange(selection)).toBe(false);
  });

  /**
   * Verifies: startOf/endOf read plain ranges, and isBefore/positionsEqual compare by line, then column.
   * Interacts with: CollaborationService.toRange, startOf, endOf, isBefore, positionsEqual.
   * Data: the range 2:4-5:1 and positions on lines 2 and 3.
   */
  it('compares plain positions by line, then column', () => {
    const range = collab.toRange({ s: { l: 2, c: 4 }, e: { l: 5, c: 1 } });
    expect(startOf(range)).toEqual({ lineNumber: 2, column: 4 });
    expect(endOf(range)).toEqual({ lineNumber: 5, column: 1 });
    expect(isBefore({ lineNumber: 2, column: 9 }, { lineNumber: 3, column: 1 })).toBe(true);
    expect(isBefore({ lineNumber: 3, column: 1 }, { lineNumber: 3, column: 1 })).toBe(false);
    expect(positionsEqual({ lineNumber: 3, column: 2 }, { lineNumber: 3, column: 1 })).toBe(false);
  });

  /**
   * Verifies: a remote edit whose DTO carries no begin positions transforms without throwing.
   * Interacts with: CollaborationService.toDocumentChange, applyTransformations.
   * Data: an insert of "x" at 1:1 with an empty begin-position list and an empty log.
   */
  it('transforms a remote edit with no begin positions against plain ranges', () => {
    const local = new CollaborationService();
    const doc = local.toDocumentChange({
      c: [{ r: { s: { l: 1, c: 1 }, e: { l: 1, c: 1 } }, t: 'x' }],
      t: Date.now(), u: {}, p: [], b: Date.now(),
    });
    expect(() => local.applyTransformations(doc, 'remote-user', { start: 0, set: false })).not.toThrow();
  });

  describe('with a concurrent local edit logged', () => {
    const remote = (line: number, col: number, endLine = line, endCol = col) => ({
      changes: [{ range: { startLineNumber: line, startColumn: col, endLineNumber: endLine, endColumn: endCol }, text: 'Y' }],
      timestamp: Date.now(), userTimestamps: {}, beginPositions: [{ lineNumber: line, column: col }], beginTime: Date.now(),
    } as any);
    const logAt = (svc: CollaborationService, range: any, text: string, beginTime = Date.now() - 5) =>
      svc.storeTransformationLog([{
        changes: [{ range, text }], timestamp: Date.now(), userTimestamps: {},
        beginPositions: [{ lineNumber: range.startLineNumber, column: range.startColumn } as any], beginTime,
      } as any], 'local-user-id');
    const at = (l: number, c: number, el = l, ec = c) =>
      ({ startLineNumber: l, startColumn: c, endLineNumber: el, endColumn: ec } as any);
    const transform = (svc: CollaborationService, doc: any) =>
      svc.applyTransformations(doc, 'remote-user-id', { start: 0, set: false })[0].range;
    const logLocal = (svc: CollaborationService, text: string) => svc.storeTransformationLog([{
      changes: [{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }, text }],
      timestamp: Date.now(), userTimestamps: {}, beginPositions: [{ lineNumber: 1, column: 1 } as any], beginTime: Date.now() - 5,
    } as any], 'local-user-id');

    /**
     * Verifies: a logged local edit records the range it replaced and the net number of lines it added.
     * Interacts with: CollaborationService.storeTransformationLog, appliedEditsLog.
     * Data: a local insert of "a\nb" at 1:1.
     */
    it('logs the replaced range and the net line change', () => {
      const svc = new CollaborationService();
      logLocal(svc, 'a\nb');
      expect(svc.appliedEditsLog[0].range).toEqual(
        { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 } as any);
      expect(svc.appliedEditsLog[0].lineDelta).toBe(1);
    });

    /**
     * Verifies: a remote edit after a logged local insert on the same line moves right by the inserted length.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local "abc" at 1:1, remote insert at 1:5.
     */
    it('shifts a remote edit later on the same line by the inserted text', () => {
      const svc = new CollaborationService();
      logLocal(svc, 'abc');
      const [change] = svc.applyTransformations(remote(1, 5), 'remote-user-id', { start: 0, set: false });
      expect(change.range).toEqual({ startLineNumber: 1, startColumn: 8, endLineNumber: 1, endColumn: 8 } as any);
    });

    /**
     * Verifies: a remote edit below a logged deletion of lines moves up by the lines removed.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local deletion of 1:1-3:1 (two lines), remote insert at 5:3.
     */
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

    /**
     * Verifies: a remote edit after text replaced by shorter text on the same line moves left by the difference.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local "Z" replacing 1:1-1:4, remote insert at 1:6.
     */
    it('shifts a remote edit left when text before it on the line was replaced by shorter text', () => {
      const svc = new CollaborationService();
      svc.storeTransformationLog([{
        changes: [{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 4 }, text: 'Z' }],
        timestamp: Date.now(), userTimestamps: {}, beginPositions: [{ lineNumber: 1, column: 1 } as any], beginTime: Date.now() - 5,
      } as any], 'local-user-id');
      const [change] = svc.applyTransformations(remote(1, 6), 'remote-user-id', { start: 0, set: false });
      expect(change.range).toEqual({ startLineNumber: 1, startColumn: 4, endLineNumber: 1, endColumn: 4 } as any);
    });

    /**
     * Verifies: a remote edit after a logged insert containing a newline moves to the new line, after the inserted text.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local "a\nb" at 1:1, remote insert at 1:5.
     */
    it('moves a remote edit down when a newline was inserted before it', () => {
      const svc = new CollaborationService();
      logLocal(svc, 'a\nb');
      const [change] = svc.applyTransformations(remote(1, 5), 'remote-user-id', { start: 0, set: false });
      expect(change.range).toEqual({ startLineNumber: 2, startColumn: 6, endLineNumber: 2, endColumn: 6 } as any);
    });

    /**
     * Verifies: a remote multi-line range shifts its start by an insert before it on the first line and keeps its end line.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local "abc" at 1:1, remote range 1:5-2:2.
     */
    it('moves only the start of a multi-line remote deletion for an insert before it on the first line', () => {
      const svc = new CollaborationService();
      logAt(svc, at(1, 1), 'abc');
      expect(transform(svc, remote(1, 5, 2, 2))).toEqual(at(1, 8, 2, 2));
    });

    /**
     * Verifies: a remote edit before a logged local edit on the same line is unchanged.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local "xyz" at 1:20, remote insert at 1:5.
     */
    it('leaves a remote edit alone when the local edit is after it on the line', () => {
      const svc = new CollaborationService();
      logAt(svc, at(1, 20), 'xyz');
      expect(transform(svc, remote(1, 5))).toEqual(at(1, 5));
    });

    /**
     * Verifies: a remote edit before a logged multi-line insert on the same line is unchanged.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local "a\nb" at 1:10, remote insert at 1:3.
     */
    it('leaves a remote edit alone when a local multi-line insert is after it on the line', () => {
      const svc = new CollaborationService();
      logAt(svc, at(1, 10), 'a\nb');
      expect(transform(svc, remote(1, 3))).toEqual(at(1, 3));
    });

    /**
     * Verifies: a remote edit after a range replaced by multi-line text lands on the new last line, offset by the replaced columns.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local "a\nb" replacing 1:1-1:4, remote insert at 1:6.
     */
    it('accounts for the replaced columns when a range is replaced by multi-line text', () => {
      const svc = new CollaborationService();
      logAt(svc, at(1, 1, 1, 4), 'a\nb');
      expect(transform(svc, remote(1, 6))).toEqual(at(2, 4));
    });

    /**
     * Verifies: a remote edit inside a range the local user replaced moves to that range's start.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local deletion of 1:2-1:8, remote insert at 1:5.
     */
    it('moves a remote position inside the replaced range to its start', () => {
      const svc = new CollaborationService();
      logAt(svc, at(1, 2, 1, 8), '');
      expect(transform(svc, remote(1, 5))).toEqual(at(1, 2));
    });

    /**
     * Verifies: of two inserts at the same position, the one whose typing began first stays in front.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations.
     * Data: local "ab" at 1:3 begun 1 s before, then 1 s after, a remote insert at 1:3.
     */
    it('orders two inserts at the same spot by who began typing first', () => {
      const first = new CollaborationService();
      logAt(first, at(1, 3), 'ab', Date.now() - 1000);
      expect(transform(first, remote(1, 3))).toEqual(at(1, 5));

      const second = new CollaborationService();
      logAt(second, at(1, 3), 'ab', Date.now() + 1000);
      expect(transform(second, remote(1, 3))).toEqual(at(1, 3));
    });
    // Applies one user's edit to a one-line document, then the other's edit transformed against it.
    const converge = (text: string, local: { r: any, t: string, begin: number, uid: string },
      incoming: { r: any, t: string, begin: number, uid: string }) => {
      const apply = (doc: string, r: any, t: string) => doc.slice(0, r.startColumn - 1) + t + doc.slice(r.endColumn - 1);
      const svc = new CollaborationService();
      svc.storeTransformationLog([{
        changes: [{ range: local.r, text: local.t }], timestamp: Date.now(), userTimestamps: {},
        beginPositions: [{ lineNumber: 1, column: local.r.startColumn } as any], beginTime: local.begin,
      } as any], local.uid);
      const [change] = svc.applyTransformations({
        changes: [{ range: incoming.r, text: incoming.t }], timestamp: Date.now(), userTimestamps: {},
        beginPositions: [{ lineNumber: 1, column: incoming.r.startColumn } as any], beginTime: incoming.begin,
      } as any, incoming.uid, { start: 0, set: false });
      return apply(apply(text, local.r, local.t), change.range, change.text as string);
    };
    const bothSides = (text: string, a: any, b: any) => [converge(text, a, b), converge(text, b, a)];

    /**
     * Verifies: a typed character and a concurrent backspace before it give the same text on both sides.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations (each side in turn).
     * Data: "abcd": user A types "X" at 1:3, user B deletes 1:2-1:3.
     */
    it('converges when one user types where the other backspaces', () => {
      const a = { r: at(1, 3), t: 'X', begin: 100, uid: 'aaaaaaaa-1' };
      const b = { r: at(1, 2, 1, 3), t: '', begin: 200, uid: 'bbbbbbbb-1' };
      expect(bothSides('abcd', a, b)).toEqual(['aXcd', 'aXcd']);
    });

    /**
     * Verifies: an insert at the start of a range another user replaces gives the same text on both sides.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations (each side in turn).
     * Data: "0123456789": local "X" at 1:5, remote "R" replacing 1:5-1:9.
     */
    it('converges when one user types at the start of a range the other replaces', () => {
      const local = { r: at(1, 5), t: 'X', begin: 200, uid: 'aaaaaaaa-1' };
      const remote = { r: at(1, 5, 1, 9), t: 'R', begin: 100, uid: 'bbbbbbbb-1' };
      expect(bothSides('0123456789', local, remote)).toEqual(['0123XR89', '0123XR89']);
    });

    /**
     * Verifies: two inserts at the same position begun at the same moment are ordered by user id, giving the same text on both sides.
     * Interacts with: CollaborationService.storeTransformationLog, applyTransformations (each side in turn).
     * Data: "abcd": "X" and "Y" both at 1:3, both begun at 100.
     */
    it('converges when two users insert at the same spot at the same moment', () => {
      const a = { r: at(1, 3), t: 'X', begin: 100, uid: 'aaaaaaaa-1' };
      const b = { r: at(1, 3), t: 'Y', begin: 100, uid: 'bbbbbbbb-1' };
      const [one, two] = bothSides('abcd', a, b);
      expect(one).toEqual(two);
    });
  });
});
