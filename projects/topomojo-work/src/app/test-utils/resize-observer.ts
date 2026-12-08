// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { onTestFinished } from 'vitest';

/**
 * jsdom has no ResizeObserver and no layout. `fakeResizeObserver()` installs a
 * ResizeObserver for the rest of the test (call it before the code under test
 * constructs one) and returns `resize(target)`, which runs the callback of
 * every observer still watching `target`, as a browser does on observe and on
 * each size change. Pair it with a `getBoundingClientRect` spy on the target
 * for the size the callback reads. `observing(target)` tells whether any
 * observer still watches it (false after `disconnect()`/`unobserve()`).
 */
export function fakeResizeObserver() {
  const observers: FakeResizeObserver[] = [];

  class FakeResizeObserver implements ResizeObserver {
    readonly targets = new Set<Element>();

    constructor(private readonly callback: ResizeObserverCallback) {
      observers.push(this);
    }

    observe(target: Element): void {
      this.targets.add(target);
    }

    unobserve(target: Element): void {
      this.targets.delete(target);
    }

    disconnect(): void {
      this.targets.clear();
    }

    notify(target: Element): void {
      const entry = { target, contentRect: target.getBoundingClientRect() } as ResizeObserverEntry;
      this.callback([entry], this);
    }
  }

  const previous = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: FakeResizeObserver,
  });
  onTestFinished(() => {
    if (previous) {
      Object.defineProperty(globalThis, 'ResizeObserver', previous);
    } else {
      delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    }
  });

  return {
    resize(target: Element): void {
      observers.filter((o) => o.targets.has(target)).forEach((o) => o.notify(target));
    },
    observing(target: Element): boolean {
      return observers.some((o) => o.targets.has(target));
    },
  };
}
