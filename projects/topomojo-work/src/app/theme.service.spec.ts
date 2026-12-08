// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { applyMonacoTheme, ThemeService } from './theme.service';
import { setPrefersDark } from './test-utils/match-media';

describe('ThemeService', () => {
  const THEME_KEY = 'topomojo.theme';
  const root = document.documentElement;

  function setup(): ThemeService {
    TestBed.configureTestingModule({});
    return TestBed.inject(ThemeService);
  }

  beforeEach(() => {
    localStorage.clear();
    root.classList.remove('dark-theme');
  });

  afterEach(() => {
    localStorage.clear();
    root.classList.remove('dark-theme');
    vi.unstubAllGlobals();
  });

  /**
   * Verifies: a saved dark theme wins over a light OS preference and is applied to <html>.
   * Interacts with: localStorage, the matchMedia fake (light OS), document.documentElement.
   * Data: topomojo.theme = dark-theme.
   */
  it('starts with the saved theme', () => {
    localStorage.setItem(THEME_KEY, 'dark-theme');

    const themes = setup();

    expect(themes.theme$.value).toBe('dark-theme');
    expect(themes.isDark).toBe(true);
    expect(root).toHaveClass('dark-theme');
  });

  /**
   * Verifies: a saved light theme wins over a dark OS preference.
   * Interacts with: localStorage, the matchMedia fake (dark OS), document.documentElement.
   * Data: topomojo.theme = light-theme, OS prefers dark.
   */
  it('keeps a saved light theme on a dark OS', () => {
    localStorage.setItem(THEME_KEY, 'light-theme');
    setPrefersDark(true);

    const themes = setup();

    expect(themes.theme$.value).toBe('light-theme');
    expect(themes.isDark).toBe(false);
    expect(root).not.toHaveClass('dark-theme');
  });

  /**
   * Verifies: with nothing saved, the OS preference decides (dark and light).
   * Interacts with: the matchMedia fake, document.documentElement.
   * Data: no saved theme; OS prefers dark, then (separately) light.
   */
  it.each([
    { prefersDark: true, theme: 'dark-theme', hasClass: true },
    { prefersDark: false, theme: 'light-theme', hasClass: false },
  ])('follows the OS preference when nothing is saved (prefers dark: $prefersDark)', ({ prefersDark, theme, hasClass }) => {
    setPrefersDark(prefersDark);

    const themes = setup();

    expect(themes.theme$.value).toBe(theme);
    expect(root.classList.contains('dark-theme')).toBe(hasClass);
  });

  /**
   * Verifies: an unknown saved value is ignored and the OS preference is used.
   * Interacts with: localStorage, the matchMedia fake (dark OS).
   * Data: topomojo.theme = sepia.
   */
  it('ignores an unknown saved value', () => {
    localStorage.setItem(THEME_KEY, 'sepia');
    setPrefersDark(true);

    const themes = setup();

    expect(themes.theme$.value).toBe('dark-theme');
  });

  /**
   * Verifies: setTheme saves a known theme and applies it to <html>.
   * Interacts with: localStorage, document.documentElement.
   * Data: a light start, then setTheme('dark-theme') and setTheme('light-theme').
   */
  it('saves and applies a theme set by name', () => {
    const themes = setup();

    themes.setTheme('dark-theme');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark-theme');
    expect(themes.theme$.value).toBe('dark-theme');
    expect(root).toHaveClass('dark-theme');

    themes.setTheme('light-theme');
    expect(localStorage.getItem(THEME_KEY)).toBe('light-theme');
    expect(root).not.toHaveClass('dark-theme');
  });

  /**
   * Verifies: setTheme ignores a value that is not a known theme: nothing is saved or emitted.
   * Interacts with: localStorage, theme$.
   * Data: a light start, then setTheme('sepia') and setTheme('dark').
   */
  it('ignores an unknown theme name', () => {
    const themes = setup();
    const seen: string[] = [];
    themes.theme$.subscribe((t) => seen.push(t));

    themes.setTheme('sepia');
    themes.setTheme('dark');

    expect(seen).toEqual(['light-theme']);
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(root).not.toHaveClass('dark-theme');
  });

  /**
   * Verifies: toggle switches between dark and light and saves each choice.
   * Interacts with: localStorage, document.documentElement.
   * Data: a light start, toggled twice.
   */
  it('toggles between dark and light and saves the choice', () => {
    const themes = setup();

    themes.toggle();
    expect(themes.isDark).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe('dark-theme');
    expect(root).toHaveClass('dark-theme');

    themes.toggle();
    expect(themes.isDark).toBe(false);
    expect(localStorage.getItem(THEME_KEY)).toBe('light-theme');
    expect(root).not.toHaveClass('dark-theme');
  });

  /**
   * Verifies: an OS preference change is followed while nothing is saved.
   * Interacts with: the matchMedia fake's change event.
   * Data: no saved theme; the OS switches to dark, then back to light.
   */
  it('follows an OS change while nothing is saved', () => {
    const themes = setup();

    setPrefersDark(true);
    expect(themes.theme$.value).toBe('dark-theme');
    expect(root).toHaveClass('dark-theme');

    setPrefersDark(false);
    expect(themes.theme$.value).toBe('light-theme');
    expect(root).not.toHaveClass('dark-theme');
  });

  /**
   * Verifies: an OS preference change is ignored once a theme is saved.
   * Interacts with: the matchMedia fake's change event, localStorage.
   * Data: setTheme('light-theme'), then the OS switches to dark.
   */
  it('ignores an OS change once a theme is saved', () => {
    const themes = setup();
    themes.setTheme('light-theme');

    setPrefersDark(true);

    expect(themes.theme$.value).toBe('light-theme');
    expect(root).not.toHaveClass('dark-theme');
  });

  /**
   * Verifies: applying a theme also sets Monaco's global theme once Monaco is loaded.
   * Interacts with: a fake window.monaco.editor.setTheme.
   * Data: a light start with Monaco loaded, then setTheme('dark-theme').
   */
  it('sets the Monaco theme to match', () => {
    const setTheme = vi.fn();
    vi.stubGlobal('monaco', { editor: { setTheme } });
    const themes = setup();

    themes.setTheme('dark-theme');

    expect(setTheme.mock.calls).toEqual([['vs'], ['vs-dark']]);
  });

  /**
   * Verifies: applyMonacoTheme (Monaco's onMonacoLoad hook) reads the theme from <html>, and does nothing without Monaco.
   * Interacts with: a fake window.monaco.editor.setTheme, document.documentElement.
   * Data: dark-theme on <html>; called once without Monaco, once with it.
   */
  it('applies the page theme to Monaco when Monaco loads', () => {
    root.classList.add('dark-theme');
    expect(() => applyMonacoTheme()).not.toThrow();

    const setTheme = vi.fn();
    vi.stubGlobal('monaco', { editor: { setTheme } });
    applyMonacoTheme();

    expect(setTheme.mock.calls).toEqual([['vs-dark']]);
  });

  /**
   * Verifies: when local storage throws (blocked storage), the OS preference is used and setTheme still applies.
   * Interacts with: Storage.prototype getItem/setItem (throwing), the matchMedia fake (dark OS).
   * Data: storage access throws; then setTheme('light-theme').
   */
  it('works without local storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    setPrefersDark(true);

    const themes = setup();
    expect(themes.theme$.value).toBe('dark-theme');

    themes.setTheme('light-theme');
    expect(themes.theme$.value).toBe('light-theme');
    expect(root).not.toHaveClass('dark-theme');
  });
});
