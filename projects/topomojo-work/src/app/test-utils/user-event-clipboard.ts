// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

/**
 * `userEvent.setup()` puts user-event's own clipboard stub on
 * `navigator.clipboard`, replacing the clipboard.ts fake from the setup files,
 * so `clipboardText()` and `failClipboardWrites()` stop seeing what the code
 * under test writes. Call this right after `userEvent.setup()` in a test that
 * asserts on the clipboard: it detaches user-event's stub, which puts back the
 * property that was there when the stub was attached (the clipboard.ts fake).
 * user-event 14 keeps the detach control under a symbol on its stub; nothing
 * happens when `navigator.clipboard` is not user-event's stub.
 */
export function restoreClipboardFake(): void {
  type Control = { detachClipboardStub?: () => void };
  const clipboard = navigator.clipboard as unknown as Record<symbol, Control | undefined>;
  for (const key of Object.getOwnPropertySymbols(clipboard)) {
    clipboard[key]?.detachClipboardStub?.();
  }
}
