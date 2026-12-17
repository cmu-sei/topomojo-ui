// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { onTestFinished } from 'vitest';

/**
 * Collects errors thrown from a DOM event listener, such as a change
 * detection error raised while Angular handles a template event. jsdom
 * reports those through a window 'error' event, and Vitest counts an
 * unhandled one as an uncaught exception that fails the run. This listener
 * cancels the event and keeps the error, so a test can pin that it is thrown.
 * Await `flush()` before asserting on the returned array.
 */
export function captureWindowErrors(): unknown[] {
  const errors: unknown[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(event.error);
    event.preventDefault();
  };
  window.addEventListener('error', onError);
  onTestFinished(() => window.removeEventListener('error', onError));
  return errors;
}
