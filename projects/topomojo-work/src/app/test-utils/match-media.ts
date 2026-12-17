// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

// A setupFiles entry. jsdom has no window.matchMedia, which ThemeService
// reads in its constructor. The fake reports no match (a light OS theme) and
// records listeners; `setPrefersDark()` switches it and fires them.
//
// Only queries made inside a test are recorded, and each is dropped when its
// test finishes, so a preference change never reaches another test's
// listeners. A query made outside a test (module scope, `beforeAll`) reports
// the preference but is never notified of a change.
//
// State resets from `onTestFinished`, not a `beforeEach`: once a spec imports
// this file, the bundler can put it in a shared chunk that runs once per
// worker, so a `beforeEach` here (or in src/test-setup.ts) does not run for
// every spec file.
import { onTestFinished, TestRunner } from 'vitest';

type Listener = (event: MediaQueryListEvent) => void;

let prefersDark = false;
let resetPending = false;
const lists = new Set<FakeMediaQueryList>();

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

/**
 * Sets the OS color-scheme preference and notifies the queries made in this
 * test. Call it inside a test: the preference goes back to light when that
 * test finishes.
 */
export function setPrefersDark(value: boolean): void {
  prefersDark = value;
  // A query created by a listener during this change only sees later changes.
  [...lists].forEach((l) => l.fire());
  if (!resetPending) {
    resetPending = true;
    onTestFinished(() => {
      prefersDark = false;
      resetPending = false;
    });
  }
}

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  writable: true,
  value: (media: string) => {
    const list = new FakeMediaQueryList(media);
    if (TestRunner.getCurrentTest()) {
      lists.add(list);
      onTestFinished(() => {
        lists.delete(list);
      });
    }
    return list as unknown as MediaQueryList;
  },
});
