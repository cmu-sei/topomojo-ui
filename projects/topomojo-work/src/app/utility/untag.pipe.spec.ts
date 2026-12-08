// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, expect, it } from 'vitest';
import { UntagPipe } from './untag.pipe';

describe('UntagPipe', () => {
  /**
   * Verifies: the "#tag" suffix of a name is dropped and the rest trimmed; empty input gives an empty string.
   * Interacts with: nothing.
   * Data: a VM name with a gamespace tag, one without, one with spaces, empty and undefined.
   */
  it.each([
    ['ubuntu#0123abcd', 'ubuntu'],
    ['ubuntu', 'ubuntu'],
    ['  kali desktop #x ', 'kali desktop'],
    ['', ''],
    [undefined, ''],
  ])('turns %s into "%s"', (value, expected) => {
    expect(new UntagPipe().transform(value)).toBe(expected);
  });
});
