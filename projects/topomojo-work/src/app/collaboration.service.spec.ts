// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { CollaborationService, defaultSelection } from './collaboration.service';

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
});
