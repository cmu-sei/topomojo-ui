// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { onTestFinished } from 'vitest';

/**
 * jsdom has no `CSS.supports()`, which AppComponent calls to validate the
 * configured brand color. This installs one for the rest of the test that
 * answers the two-argument form (`CSS.supports(property, value)`) with jsdom's
 * own style parser: a value it accepts for the property is supported.
 */
export function fakeCssSupports(): void {
  const css = (globalThis.CSS ?? {}) as typeof CSS;
  const hadCss = 'CSS' in globalThis;
  const previous = Object.getOwnPropertyDescriptor(css, 'supports');
  Object.defineProperty(css, 'supports', {
    configurable: true,
    writable: true,
    value: (property: string, value = ''): boolean => {
      const style = document.createElement('div').style;
      style.setProperty(property, value);
      return style.getPropertyValue(property) !== '';
    },
  });
  if (!hadCss) {
    Object.defineProperty(globalThis, 'CSS', { configurable: true, writable: true, value: css });
  }
  onTestFinished(() => {
    if (previous) {
      Object.defineProperty(css, 'supports', previous);
    } else {
      delete (css as { supports?: unknown }).supports;
    }
    if (!hadCss) {
      delete (globalThis as { CSS?: unknown }).CSS;
    }
  });
}
