// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, expect, it } from 'vitest';
import { ClockPipe } from './clock.pipe';

describe('ClockPipe', () => {
  /**
   * Verifies: milliseconds are shown as zero-padded hh:mm:ss, dropping the fraction of a second.
   * Interacts with: nothing.
   * Data: 0, 59.9 s, 1 h 2 min 3 s, and more than 99 hours.
   */
  it.each([
    [0, '00:00:00'],
    [59_900, '00:00:59'],
    [(3600 + 120 + 3) * 1000, '01:02:03'],
    [100 * 3600 * 1000, '100:00:00'],
  ])('shows %i ms as %s', (ms, expected) => {
    expect(new ClockPipe().transform(ms)).toBe(expected);
  });
});
