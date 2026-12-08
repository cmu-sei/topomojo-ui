// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

// A setupFiles entry. jsdom has no navigator.clipboard, which the admin log
// viewer writes to. The fake keeps the last text written; `clipboardText()`
// reads it and `failClipboardWrites()` makes the next writes reject.
import { onTestFinished } from 'vitest';

let text = '';
let failure: unknown = null;

/** The last text the code under test wrote to the clipboard. */
export function clipboardText(): string {
  return text;
}

/** Makes clipboard writes reject with `reason` for the rest of the test. */
export function failClipboardWrites(reason: unknown): void {
  failure = reason;
  onTestFinished(() => {
    failure = null;
  });
}

// State is reset when the test that changed it finishes. (A `beforeEach` here
// would not do: once a spec imports this file, the bundler puts it in a shared
// chunk that runs once per worker, not once per spec file.)
function resetTextAfterTest(): void {
  try {
    onTestFinished(() => {
      text = '';
    });
  } catch {
    // Written outside a test (no current test to attach to).
  }
}

Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: {
    writeText: (value: string): Promise<void> => {
      if (failure !== null) {
        return Promise.reject(failure);
      }
      text = value;
      resetTextAfterTest();
      return Promise.resolve();
    },
    readText: (): Promise<string> => Promise.resolve(text),
  },
});

