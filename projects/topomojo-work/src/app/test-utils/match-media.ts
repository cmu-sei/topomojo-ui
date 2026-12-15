// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

// A setupFiles entry. jsdom has no window.matchMedia, which ThemeService
// reads in its constructor. The fake reports no match (a light OS theme) and
// records listeners; `setPrefersDark()` switches it and fires them.
// `resetMatchMedia()` runs before every test from src/test-setup.ts.

type Listener = (event: MediaQueryListEvent) => void;

let prefersDark = false;
const lists: FakeMediaQueryList[] = [];

class FakeMediaQueryList {
  private listeners: Listener[] = [];
  onchange: Listener | null = null;
  constructor(readonly media: string) {}
  get matches(): boolean {
    return this.media.includes('dark') ? prefersDark : false;
  }
  addEventListener(_type: string, listener: Listener): void {
    this.listeners.push(listener);
  }
  removeEventListener(_type: string, listener: Listener): void {
    this.listeners = this.listeners.filter((l) => l !== listener);
  }
  addListener(listener: Listener): void {
    this.addEventListener('change', listener);
  }
  removeListener(listener: Listener): void {
    this.removeEventListener('change', listener);
  }
  dispatchEvent(): boolean {
    return true;
  }
  fire(): void {
    const event = { matches: this.matches, media: this.media } as MediaQueryListEvent;
    this.listeners.forEach((l) => l(event));
    this.onchange?.(event);
  }
}

/** Sets the OS color-scheme preference and notifies every query made in this test. */
export function setPrefersDark(value: boolean): void {
  prefersDark = value;
  lists.forEach((l) => l.fire());
}

/**
 * Goes back to a light OS theme and drops the queries made so far, so a later
 * test doesn't notify an earlier test's listeners. src/test-setup.ts calls it
 * before each test. (A `beforeEach` here would not do: once a spec imports
 * this file, the bundler puts it in a shared chunk that runs once per worker,
 * not once per spec file.)
 */
export function resetMatchMedia(): void {
  prefersDark = false;
  lists.length = 0;
}

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  writable: true,
  value: (media: string) => {
    const list = new FakeMediaQueryList(media);
    lists.push(list);
    return list as unknown as MediaQueryList;
  },
});

