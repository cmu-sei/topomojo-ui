// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, expect, it } from 'vitest';
import { JsonParsePipe } from './json-parse.pipe';

describe('JsonParsePipe', () => {
  /**
   * Verifies: a JSON string is parsed into its value.
   * Interacts with: JSON.parse.
   * Data: an object with a nested array.
   */
  it('parses a JSON string', () => {
    expect(new JsonParsePipe().transform('{"a":[1,2],"b":"x"}')).toEqual({ a: [1, 2], b: 'x' });
  });

  /**
   * Verifies: invalid JSON throws, as JSON.parse does (current behavior).
   * Interacts with: JSON.parse.
   * Data: a string that is not JSON.
   */
  it('throws on a string that is not JSON', () => {
    expect(() => new JsonParsePipe().transform('not json')).toThrow(SyntaxError);
  });
});
