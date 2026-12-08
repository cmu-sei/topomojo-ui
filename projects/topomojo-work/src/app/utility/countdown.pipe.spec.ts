// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, expect, it } from 'vitest';
import { CountdownPipe } from './countdown.pipe';

describe('CountdownPipe', () => {
  /**
   * Verifies: milliseconds remaining are shown in the largest whole unit, without a suffix word.
   * Interacts with: nothing.
   * Data: 30 s, 90 s, 2.5 h, 3 days and under a second.
   */
  it.each([
    [30 * 1000, '30s'],
    [90 * 1000, '1m'],
    [2.5 * 3600 * 1000, '2h'],
    [3 * 24 * 3600 * 1000, '3d'],
    [999, ''],
  ])('shows %i ms as "%s"', (ms, expected) => {
    expect(new CountdownPipe().transform(ms)).toBe(expected);
  });
});
