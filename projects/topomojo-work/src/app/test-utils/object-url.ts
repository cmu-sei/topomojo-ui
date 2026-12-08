// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { onTestFinished, vi } from 'vitest';

/**
 * jsdom has neither `URL.createObjectURL` nor `URL.revokeObjectURL` (the admin
 * background upload previews the chosen image with one; the workspace export
 * download links to one). This installs both for the rest of the test:
 * `createObjectURL` hands out `blob:test/1`, `blob:test/2`, ... and records the
 * blob or file it was given, `revokeObjectURL` records the URL. Whatever was
 * there before is put back when the test finishes.
 */
export function fakeObjectUrls() {
  let next = 0;
  const createObjectURL = vi.fn((_obj: Blob | MediaSource) => `blob:test/${++next}`);
  const revokeObjectURL = vi.fn((_url: string) => {});
  const names = ['createObjectURL', 'revokeObjectURL'] as const;
  const before = names.map((name) => Object.getOwnPropertyDescriptor(URL, name));
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revokeObjectURL });
  onTestFinished(() => {
    names.forEach((name, i) => {
      const descriptor = before[i];
      if (descriptor) {
        Object.defineProperty(URL, name, descriptor);
      } else {
        delete (URL as Partial<Record<(typeof names)[number], unknown>>)[name];
      }
    });
  });
  return { createObjectURL, revokeObjectURL };
}
