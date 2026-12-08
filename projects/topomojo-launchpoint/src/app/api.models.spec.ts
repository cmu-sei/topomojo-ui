// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { TimeWindow } from './api.models';

const NOW = new Date('2026-06-01T12:00:00Z');
const MINUTE = 60_000;

function at(offsetMs: number): Date {
  return new Date(NOW.valueOf() + offsetMs);
}

describe('TimeWindow', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Verifies: the window is before, during or after the session depending on where now falls between the start and
   * end times, and the countdown is the time to the next boundary (start when before, end when during, else 0).
   * Interacts with: the system clock (faked at 2026-06-01T12:00Z).
   * Data: start and end times around now, including the API's empty date (0001-01-01, a negative timestamp).
   */
  it.each([
    ['not started yet', at(10 * MINUTE), at(70 * MINUTE), -1, 'isBefore', 10 * MINUTE],
    ['without a start time', new Date('0001-01-01T00:00:00Z'), at(70 * MINUTE), -1, 'isBefore', 0],
    ['running', at(-10 * MINUTE), at(50 * MINUTE), 0, 'isDuring', 50 * MINUTE],
    ['started now', at(0), at(60 * MINUTE), 0, 'isDuring', 60 * MINUTE],
    ['running with no end time', at(-10 * MINUTE), new Date('0001-01-01T00:00:00Z'), 0, 'isDuring', 0],
    ['ending exactly now', at(-60 * MINUTE), at(0), 0, 'isDuring', 0],
    ['over', at(-70 * MINUTE), at(-10 * MINUTE), 1, 'isAfter', 0],
  ] as const)('reports a session %s', (_label, start, end, window, flag, countdown) => {
    const tw = new TimeWindow(start, end);

    expect(tw.window).toBe(window);
    expect({ isBefore: tw.isBefore, isDuring: tw.isDuring, isAfter: tw.isAfter }).toEqual({
      isBefore: flag === 'isBefore',
      isDuring: flag === 'isDuring',
      isAfter: flag === 'isAfter',
    });
    expect(tw.countdown).toBe(countdown);
  });

  /**
   * Verifies: ISO date strings, as the API's JSON delivers them, are read the same as Date objects.
   * Interacts with: the system clock (faked).
   * Data: start 5 minutes ago and end in 25 minutes, as strings.
   */
  it('reads the ISO strings the API sends', () => {
    const tw = new TimeWindow(
      at(-5 * MINUTE).toISOString() as unknown as Date,
      at(25 * MINUTE).toISOString() as unknown as Date,
    );

    expect(tw.isDuring).toBe(true);
    expect(tw.countdown).toBe(25 * MINUTE);
  });
});
