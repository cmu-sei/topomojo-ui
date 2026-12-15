// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

// A setupFiles entry. jsdom has no window.matchMedia, which ThemeService
// reads in its constructor. The fake reports no match (a light OS theme) and
// records listeners; `setPrefersDark()` switches it and fires them.
import { expect, onTestFinished } from 'vitest';

type Listener = (event: MediaQueryListEvent) => void;

let prefersDark = false;
let resetPending = false;
// The queries made so far, each with the test that made it. Only the current
// test's queries are kept: earlier tests' listeners are never notified. A query
// made outside a test (module scope, `beforeAll`) is kept under its spec file
// and notified by every test in that file.
let lists: { list: FakeMediaQueryList; test: string }[] = [];

function currentTest(): string {
  const { testPath, currentTestName } = expect.getState();
  return currentTestName ? `${testPath} > ${currentTestName}` : `${testPath}`;
}

function notified(entry: { test: string }, test: string): boolean {
  return entry.test === test || test.startsWith(`${entry.test} > `);
}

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
 * test finishes. (A `beforeEach` here, or in src/test-setup.ts, would not do:
 * once a spec imports this file, the bundler can put it in a shared chunk
 * that runs once per worker, not once per spec file.)
 */
export function setPrefersDark(value: boolean): void {
  prefersDark = value;
  const test = currentTest();
  lists.filter((l) => notified(l, test)).forEach((l) => l.list.fire());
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
    const test = currentTest();
    const list = new FakeMediaQueryList(media);
    lists = [...lists.filter((l) => notified(l, test)), { list, test }];
    return list as unknown as MediaQueryList;
  },
});
