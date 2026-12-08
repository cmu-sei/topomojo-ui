// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { vi } from 'vitest';

/** The stylesheet Console Forge's status overlay fetches, relative to the app's base URL. */
export const PICO_CSS_URL = 'assets/pico.min.css';

/**
 * Console Forge's status overlay (`cf-console-status`) fetches
 * `assets/pico.min.css` after its view initializes. Under Node, `fetch` rejects
 * a relative URL ("Failed to parse URL"), so a spec that renders the real
 * Console Forge calls this in `beforeEach`: `fetch` answers that one URL with
 * an empty CSS response, and rejects anything else so an unexpected request
 * still fails the test. `restoreMocks` in vitest.config.ts removes the spy
 * after each test. Returns the spy.
 */
export function stubPicoCssFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === PICO_CSS_URL) {
      return Promise.resolve(new Response('', { status: 200, headers: { 'Content-Type': 'text/css' } }));
    }
    return Promise.reject(new Error(`Unexpected fetch in a spec: ${url}`));
  });
}
