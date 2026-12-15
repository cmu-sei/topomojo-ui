// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { setPrefersDark } from './match-media';

describe('matchMedia fake', () => {
  const DARK = '(prefers-color-scheme: dark)';
  let outsideTest: MediaQueryList;
  const outsideListener = vi.fn();
  let earlierTest: MediaQueryList;
  const earlierListener = vi.fn();

  beforeAll(() => {
    outsideTest = window.matchMedia(DARK);
    outsideTest.addEventListener('change', outsideListener);
  });

  /**
   * Verifies: a query made in a test starts light, and a preference change in the same test notifies it.
   * Interacts with: window.matchMedia (the fake), setPrefersDark.
   * Data: the dark color-scheme query.
   */
  it('notifies the queries made in the same test', () => {
    earlierTest = window.matchMedia(DARK);
    earlierTest.addEventListener('change', earlierListener);
    expect(earlierTest.matches).toBe(false);

    setPrefersDark(true);

    expect(earlierTest.matches).toBe(true);
    expect(earlierListener).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ matches: true, media: DARK }));
  });

  /**
   * Verifies: the preference is light again in the next test, and a change there reaches neither the previous test's
   * query nor one made outside a test (in beforeAll), which still reports the preference.
   * Interacts with: window.matchMedia (the fake), setPrefersDark.
   * Data: the previous test's query, the beforeAll query, a new query.
   */
  it('resets after each test and never notifies another test or a query made outside one', () => {
    earlierListener.mockClear();
    const current = window.matchMedia(DARK);
    const currentListener = vi.fn();
    current.addEventListener('change', currentListener);
    expect(current.matches).toBe(false);

    setPrefersDark(true);

    expect(currentListener).toHaveBeenCalledOnce();
    expect(earlierListener).not.toHaveBeenCalled();
    expect(outsideListener).not.toHaveBeenCalled();
    expect(outsideTest.matches).toBe(true);
  });
});
