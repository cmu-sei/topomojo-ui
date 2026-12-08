// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, expect, it } from 'vitest';
import { SpacesPipe } from './spaces.pipe';

describe('SpacesPipe', () => {
  /**
   * Verifies: a space goes between a lowercase letter or digit and the capital that follows it, so the API's
   * PascalCase error codes read as words; other text is unchanged.
   * Interacts with: nothing.
   * Data: API error codes (GamespaceNotFound, Code404Error), text with no capitals, runs of capitals, an empty string.
   */
  it.each([
    ['GamespaceNotFound', 'Gamespace Not Found'],
    ['Code404Error', 'Code404 Error'],
    ['already spaced words', 'already spaced words'],
    ['HTTPError', 'HTTPError'],
    ['InvalidHTTPRequest', 'Invalid HTTPRequest'],
    ['', ''],
  ])('shows "%s" as "%s"', (value, expected) => {
    expect(new SpacesPipe().transform(value)).toBe(expected);
  });
});
