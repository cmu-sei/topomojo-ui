// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgedDatePipe } from './aged-date.pipe';

describe('AgedDatePipe', () => {
  const now = new Date('2026-06-15T12:00:00Z');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });

  afterEach(() => vi.useRealTimers());

  /**
   * Verifies: the age is shown in the largest whole unit (seconds, minutes, hours or days) with "ago".
   * Interacts with: the system clock (faked).
   * Data: dates 45 s, 5 min, 3 h and 2 days before now.
   */
  it.each([
    [45 * 1000, '45s ago'],
    [5 * 60 * 1000, '5m ago'],
    [3 * 60 * 60 * 1000, '3h ago'],
    [2 * 24 * 60 * 60 * 1000, '2d ago'],
  ])('shows an age of %i ms as %s', (ms, expected) => {
    const pipe = new AgedDatePipe();
    expect(pipe.transform(new Date(now.valueOf() - ms).toISOString())).toBe(expected);
  });

  /**
   * Verifies: a date less than a second old has no unit, only "ago".
   * Interacts with: the system clock (faked).
   * Data: the current time.
   */
  it('shows only "ago" for a date less than a second old', () => {
    expect(new AgedDatePipe().transform(now.toISOString())).toBe(' ago');
  });
});
