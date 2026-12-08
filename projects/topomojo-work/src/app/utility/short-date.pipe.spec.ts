// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, expect, it } from 'vitest';
import { ShortDatePipe } from './short-date.pipe';

describe('ShortDatePipe', () => {
  /**
   * Verifies: a date string is shown as the locale's short date, without the time.
   * Interacts with: Date.toLocaleDateString (the runner's locale).
   * Data: an ISO timestamp.
   */
  it('shows the locale date of a timestamp', () => {
    const value = '2026-03-04T10:20:30';
    expect(new ShortDatePipe().transform(value)).toBe(new Date(value).toLocaleDateString());
  });
});
