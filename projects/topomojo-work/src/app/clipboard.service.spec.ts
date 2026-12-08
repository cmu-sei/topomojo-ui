// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ClipboardService } from './clipboard.service';

describe('ClipboardService', () => {
  // jsdom has no document.execCommand; define one the test can watch (removed after each test).
  let copied: Array<{ command: string; selected: string; attached: boolean; position: string }>;

  beforeEach(() => {
    copied = [];
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      writable: true,
      value: (command: string) => {
        const field = document.body.querySelector('textarea')!;
        copied.push({
          command,
          selected: field.value.substring(field.selectionStart, field.selectionEnd),
          attached: field.isConnected,
          position: field.style.position,
        });
        return true;
      },
    });
  });

  afterEach(() => {
    delete (document as Partial<Document>).execCommand;
  });

  /**
   * Verifies: copyToClipboard selects the text in an off-screen textarea, runs the copy command, then removes it.
   * Interacts with: the real DOCUMENT, document.execCommand (defined by the test).
   * Data: the text 'ssh user@10.0.0.5'.
   */
  it('copies the text through a temporary selected textarea', () => {
    TestBed.configureTestingModule({});
    const clipboard = TestBed.inject(ClipboardService);
    const before = document.body.children.length;

    clipboard.copyToClipboard('ssh user@10.0.0.5');

    expect(copied).toEqual([{ command: 'copy', selected: 'ssh user@10.0.0.5', attached: true, position: 'fixed' }]);
    expect(document.body.children.length).toBe(before);
    expect(document.querySelector('textarea')).toBeNull();
  });

  /**
   * Verifies: an execCommand spy sees exactly one copy per call.
   * Interacts with: the real DOCUMENT, document.execCommand (spied).
   * Data: two copies.
   */
  it('runs one copy command per call', () => {
    TestBed.configureTestingModule({});
    const clipboard = TestBed.inject(ClipboardService);
    const exec = vi.spyOn(document, 'execCommand');

    clipboard.copyToClipboard('a');
    clipboard.copyToClipboard('b');

    expect(exec.mock.calls).toEqual([['copy'], ['copy']]);
    expect(copied.map((c) => c.selected)).toEqual(['a', 'b']);
  });
});
