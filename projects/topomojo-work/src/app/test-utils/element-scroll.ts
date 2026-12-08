// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { onTestFinished, vi } from 'vitest';

/**
 * jsdom has no `Element.prototype.scroll`, which the admin dispatcher calls to
 * keep its log scrolled to the bottom; without it the call throws. This puts
 * a recording `scroll` on `Element.prototype` for the rest of the test and
 * puts back whatever was there when the test finishes. Each call is recorded with the element it
 * was called on, so a test can assert where and how the code scrolled.
 */
export function fakeElementScroll() {
  const scroll = vi.fn(function (this: Element, _options?: ScrollToOptions) {});
  const before = Object.getOwnPropertyDescriptor(Element.prototype, 'scroll');
  Object.defineProperty(Element.prototype, 'scroll', {
    configurable: true,
    writable: true,
    value: scroll,
  });
  onTestFinished(() => {
    if (before) {
      Object.defineProperty(Element.prototype, 'scroll', before);
    } else {
      delete (Element.prototype as { scroll?: unknown }).scroll;
    }
  });
  return scroll;
}
