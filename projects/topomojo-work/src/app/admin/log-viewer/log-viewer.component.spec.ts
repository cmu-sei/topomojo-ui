// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, of, Subject } from 'rxjs';
import { AdminService } from '../../api/admin.service';
import { ApiStub } from '../../test-utils/api-stub';
import { clipboardText, failClipboardWrites } from '../../test-utils/clipboard';
import { renderComponent } from '../../test-utils/render-component';
import { flush } from '../../test-utils/unhandled-rx-errors';
import { restoreClipboardFake } from '../../test-utils/user-event-clipboard';
import { SpinnerComponent } from '../../utility/spinner/spinner.component';
import { LogViewerComponent } from './log-viewer.component';

interface LogEntry {
  timestamp: string;
  message: string;
  stackTrace?: string;
}

const entries: LogEntry[] = [
  { timestamp: '2026-06-01T10:00:00Z', message: 'Vm deploy failed', stackTrace: 'at Deploy()\nat Run()' },
  { timestamp: '2026-06-01T11:00:00Z', message: 'Hub disconnected' },
];

describe('LogViewerComponent', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderLog(reply: () => Observable<LogEntry[]> = () => of(entries)) {
    const adminApi = {
      getlog: vi.fn((_since: string) => reply()),
    } satisfies ApiStub<AdminService>;
    const result = await renderComponent(LogViewerComponent, {
      declarations: [SpinnerComponent],
      imports: [FontAwesomeModule],
      providers: [{ provide: AdminService, useValue: adminApi }],
    });
    return { ...result, adminApi };
  }

  function entryBlocks(container: Element): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>('.mb-3'));
  }

  function icon(button: HTMLElement): string | null {
    return button.querySelector('svg')?.getAttribute('data-icon') ?? null;
  }

  /**
   * Verifies: the log's error entries are listed with their time and message, collapsed.
   * Interacts with: AdminService.getlog.
   * Data: two entries, one with a stack trace.
   */
  it('lists the error entries collapsed', async () => {
    const { adminApi, container } = await renderLog();

    expect(adminApi.getlog).toHaveBeenCalledWith('');
    expect(screen.getByText('Vm deploy failed')).toBeInTheDocument();
    expect(screen.getByText('2026-06-01T11:00:00Z')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Expand stack trace' })).toHaveLength(2);
    expect(container.querySelector('pre')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy log entry to clipboard' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: an empty log says there are no errors.
   * Interacts with: AdminService.getlog.
   * Data: an empty list.
   */
  it('says there are no errors for an empty log', async () => {
    await renderLog(() => of([]));

    expect(screen.getByText('No errors to display.')).toBeInTheDocument();
  });

  /**
   * Verifies: a spinner shows until the log arrives.
   * Interacts with: AdminService.getlog (a pending Subject), real SpinnerComponent.
   * Data: one reply pushed after render.
   */
  it('shows a spinner until the log arrives', async () => {
    const reply = new Subject<LogEntry[]>();
    const { fixture, container } = await renderLog(() => reply);
    expect(container.querySelector('app-spinner')).toBeInTheDocument();

    reply.next(entries);
    fixture.detectChanges();

    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(screen.getByText('Hub disconnected')).toBeInTheDocument();
  });

  /**
   * Verifies: expanding an entry shows its stack trace and copy button, expanding another collapses the
   * first, and collapsing hides it again.
   * Interacts with: the expand buttons.
   * Data: two entries.
   */
  it('expands one entry at a time to its stack trace', async () => {
    const user = userEvent.setup();
    const { container } = await renderLog();
    const [first, second] = entryBlocks(container);

    await user.click(within(first).getByRole('button', { name: 'Expand stack trace' }));
    expect(first.querySelector('pre')?.textContent).toBe('at Deploy()\nat Run()');
    expect(icon(within(first).getByRole('button', { name: 'Collapse stack trace' }))).toBe('caret-down');
    expect(within(first).getByRole('button', { name: 'Copy log entry to clipboard' })).toBeInTheDocument();

    await user.click(within(second).getByRole('button', { name: 'Expand stack trace' }));
    expect(first.querySelector('pre')).not.toBeInTheDocument();
    expect(second.querySelector('pre')).toBeInTheDocument();

    await user.click(within(second).getByRole('button', { name: 'Collapse stack trace' }));
    expect(container.querySelector('pre')).not.toBeInTheDocument();
  });

  /**
   * Verifies: Copy puts the entry's time, message and stack trace on the clipboard and shows a check for 4 s.
   * Interacts with: navigator.clipboard (clipboard.ts fake), a 4 s setTimeout (fake timers).
   * Data: the first entry.
   */
  it('copies the entry and shows a check for four seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    restoreClipboardFake();
    const { fixture, container } = await renderLog();
    const first = entryBlocks(container)[0];
    await user.click(within(first).getByRole('button', { name: 'Expand stack trace' }));
    const copy = within(first).getByRole('button', { name: 'Copy log entry to clipboard' });

    await user.click(copy);
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(clipboardText()).toBe('2026-06-01T10:00:00Z\nVm deploy failed\n\nat Deploy()\nat Run()');
    expect(icon(copy)).toBe('clipboard-check');
    expect(copy.querySelector('svg')?.closest('fa-icon')).toHaveClass('text-success');

    await vi.advanceTimersByTimeAsync(4000);
    fixture.detectChanges();
    expect(icon(copy)).toBe('clipboard');
  });

  /**
   * Verifies: an entry with no stack trace copies its time and message with an empty trace.
   * Interacts with: navigator.clipboard (clipboard.ts fake).
   * Data: the second entry, which has no stack trace.
   */
  it('copies an entry without a stack trace', async () => {
    const user = userEvent.setup();
    restoreClipboardFake();
    const { container } = await renderLog();
    const second = entryBlocks(container)[1];
    await user.click(within(second).getByRole('button', { name: 'Expand stack trace' }));

    await user.click(within(second).getByRole('button', { name: 'Copy log entry to clipboard' }));
    await flush();

    expect(clipboardText()).toBe('2026-06-01T11:00:00Z\nHub disconnected\n\n');
  });

  /**
   * Verifies: a rejected clipboard write shows no check and logs nothing.
   * Interacts with: navigator.clipboard (failClipboardWrites).
   * Data: the first entry; the clipboard rejects with NotAllowedError.
   */
  it('shows no check when the clipboard write fails', async () => {
    failClipboardWrites(new DOMException('denied', 'NotAllowedError'));
    const user = userEvent.setup();
    restoreClipboardFake();
    const { fixture, container } = await renderLog();
    const first = entryBlocks(container)[0];
    await user.click(within(first).getByRole('button', { name: 'Expand stack trace' }));
    const copy = within(first).getByRole('button', { name: 'Copy log entry to clipboard' });

    await user.click(copy);
    await flush();
    fixture.detectChanges();

    expect(clipboardText()).toBe('');
    expect(icon(copy)).toBe('clipboard');
  });

  /**
   * Verifies: the log is asked for again every 30 seconds.
   * Interacts with: AdminService.getlog, the 30 s interval (fake timers).
   * Data: 30 s of fake time.
   */
  it('reloads the log every 30 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { adminApi } = await renderLog();

    await vi.advanceTimersByTimeAsync(30_000);

    expect(adminApi.getlog).toHaveBeenCalledTimes(2);
  });
});
