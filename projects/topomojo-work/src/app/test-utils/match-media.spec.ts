// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { setPrefersDark } from './match-media';

describe('matchMedia fake', () => {
  const DARK = '(prefers-color-scheme: dark)';
  let outsideTest: MediaQueryList;
  const outsideListener = vi.fn();
  let earlierTest: MediaQueryList;
  // A plain array, not vi.fn(): clearMocks clears mock calls before each test, and the second test reads these.
  const earlierEvents: Pick<MediaQueryListEvent, 'matches' | 'media'>[] = [];
  const darkEvent = { matches: true, media: DARK };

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
    earlierTest.addEventListener('change', ({ matches, media }) => earlierEvents.push({ matches, media }));
    expect(earlierTest.matches).toBe(false);

    setPrefersDark(true);

    expect(earlierTest.matches).toBe(true);
    expect(earlierEvents).toEqual([darkEvent]);
  });

  /**
   * Verifies: the preference is light again in the next test, and a change there reaches neither the previous test's
   * query nor one made outside a test (in beforeAll), which still reports the preference.
   * Runs after the previous test, which made the earlier query and switched to dark.
   * Interacts with: window.matchMedia (the fake), setPrefersDark.
   * Data: the previous test's query, the beforeAll query, a new query.
   */
  it('resets after each test and never notifies another test or a query made outside one', () => {
    expect(earlierEvents, 'the previous test made its query and switched to dark').toEqual([darkEvent]);
    expect(earlierTest.matches).toBe(false);
    const current = window.matchMedia(DARK);
    const currentListener = vi.fn();
    current.addEventListener('change', currentListener);
    expect(current.matches).toBe(false);

    setPrefersDark(true);

    expect(currentListener).toHaveBeenCalledOnce();
    expect(earlierEvents).toEqual([darkEvent]);
    expect(outsideListener).not.toHaveBeenCalled();
    expect(outsideTest.matches).toBe(true);
  });

  /**
   * Verifies: a query made by a listener while a change is being delivered misses that change and hears the next one.
   * Interacts with: window.matchMedia (the fake), setPrefersDark.
   * Data: the dark color-scheme query, made once by the first query's listener.
   */
  it('notifies a query made during a change only of later changes', () => {
    const first = window.matchMedia(DARK);
    const made: MediaQueryList[] = [];
    const madeListener = vi.fn();
    first.addEventListener('change', () => {
      if (made.length === 0) {
        made.push(window.matchMedia(DARK));
        made[0].addEventListener('change', madeListener);
      }
    });

    setPrefersDark(true);

    expect(made).toHaveLength(1);
    expect(madeListener).not.toHaveBeenCalled();

    setPrefersDark(false);

    expect(madeListener).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ matches: false, media: DARK }));
  });
});
