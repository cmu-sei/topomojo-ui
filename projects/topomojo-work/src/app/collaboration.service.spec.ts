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
});
