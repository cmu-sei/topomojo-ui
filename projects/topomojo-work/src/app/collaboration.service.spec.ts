// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { CollaborationService, defaultSelection, isEmptyRange } from './collaboration.service';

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
});
