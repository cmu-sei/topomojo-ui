// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { By } from '@angular/platform-browser';
import { HttpErrorResponse, HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { screen, within } from '@testing-library/angular';
import { Subject } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { ProgressbarModule } from 'ngx-bootstrap/progressbar';
import { FileService } from '../api/file.service';
import { IsoFile } from '../api/gen/models';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { captureUnhandledRxErrors, flush } from '../test-utils/unhandled-rx-errors';
import { IsoManagerComponent } from './iso-manager.component';

@Component({ selector: 'app-dropzone', template: '<ng-content></ng-content>', standalone: false })
class DropzoneStubComponent {
  @Output() dropped = new EventEmitter<File[]>();
}

@Component({ selector: 'app-iso-selector', template: '', standalone: false })
class IsoSelectorStubComponent {
  @Input() guid = '';
  @Input() collapsed = false;
  @Input() canDelete = false;
  @Input() showWorkspaceContext = false;
  @Output() added = new EventEmitter<IsoFile>();
  @Output() deleted = new EventEmitter<IsoFile>();
  // The manager calls refresh(true) on its #selector child after uploads finish.
  refresh = vi.fn<(force?: boolean) => void>();
}

function progress(loaded: number, total?: number): HttpEvent<boolean> {
  return { type: HttpEventType.UploadProgress, loaded, total };
}

describe('IsoManagerComponent', () => {
  // Finished uploads refresh the selector after a 2 s debounce (rxjs asyncScheduler: setInterval, Date.now).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderManager(inputs: { guid?: string; canDelete?: boolean; showWorkspaceContext?: boolean } = {}) {
    const uploads = new Map<string, Subject<HttpEvent<boolean>>>();
    const fileApi = {
      uploadIso: vi.fn((_id: string, file: File) => {
        const upload = new Subject<HttpEvent<boolean>>();
        uploads.set(file.name, upload);
        return upload;
      }),
    } satisfies ApiStub<FileService>;
    const result = await renderComponent(IsoManagerComponent, {
      imports: [FontAwesomeModule, ProgressbarModule],
      declarations: [DropzoneStubComponent, IsoSelectorStubComponent],
      providers: [{ provide: FileService, useValue: fileApi }],
      componentInputs: { guid: 'ws-1', ...inputs },
    });
    const dropzone = result.fixture.debugElement.query(By.directive(DropzoneStubComponent))
      .componentInstance as DropzoneStubComponent;
    const selector = result.fixture.debugElement.query(By.directive(IsoSelectorStubComponent))
      .componentInstance as IsoSelectorStubComponent;
    const drop = (...files: File[]) => {
      dropzone.dropped.emit(files);
      result.fixture.detectChanges();
    };
    const send = (name: string, event: HttpEvent<boolean>) => {
      uploads.get(name)!.next(event);
      result.fixture.detectChanges();
    };
    const finish = (name: string) => {
      uploads.get(name)!.next(new HttpResponse({ body: true }));
      uploads.get(name)!.complete();
      result.fixture.detectChanges();
    };
    return { ...result, fileApi, uploads, dropzone, selector, drop, send, finish };
  }

  const file = (name: string) => new File(['x'], name, { type: 'application/octet-stream' });

  /**
   * Verifies: the selector gets the workspace id and, by default, no delete permission and no
   * cross-workspace context.
   * Interacts with: the app-iso-selector child (stub).
   * Data: guid ws-1, no other inputs.
   */
  it('passes the workspace id and no delete permission by default', async () => {
    const { selector } = await renderManager();

    expect(selector.guid).toBe('ws-1');
    expect(selector.canDelete).toBe(false);
    expect(selector.showWorkspaceContext).toBe(false);
  });

  /**
   * Verifies: canDelete and showWorkspaceContext pass through to the selector.
   * Interacts with: the app-iso-selector child (stub).
   * Data: canDelete true, showWorkspaceContext true (the admin global ISO manager's inputs).
   */
  it('passes delete permission and workspace context to the selector', async () => {
    const { selector } = await renderManager({ canDelete: true, showWorkspaceContext: true });

    expect(selector.canDelete).toBe(true);
    expect(selector.showWorkspaceContext).toBe(true);
  });

  /**
   * Verifies: the drag hint is projected into the dropzone.
   * Interacts with: the app-dropzone child (stub projecting its content).
   * Data: none.
   */
  it('shows the drag hint inside the dropzone', async () => {
    const { container } = await renderManager();

    expect(container.querySelector('app-dropzone')).toContainElement(screen.getByText('or drag files here.'));
  });

  /**
   * Verifies: each dropped file uploads to the workspace, and its progress shows by name and percent.
   * Interacts with: the dropzone's dropped output, FileService.uploadIso, the real progressbar.
   * Data: one file; upload progress 25 of 100 bytes, then 50.
   */
  it('uploads dropped files and shows their progress', async () => {
    const { fileApi, drop, send } = await renderManager();
    const iso = file('tools.iso');

    drop(iso);
    expect(fileApi.uploadIso).toHaveBeenCalledExactlyOnceWith('ws-1', iso);
    expect(screen.queryByText('tools.iso')).not.toBeInTheDocument();

    send('tools.iso', progress(25, 100));
    expect(screen.getByText('tools.iso')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    expect(screen.getByRole('progressbar')).toHaveTextContent('25%');

    send('tools.iso', progress(50, 100));
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getAllByText('tools.iso')).toHaveLength(1);
  });

  /**
   * Verifies: progress rounds up, and an event without a total counts as complete.
   * Interacts with: FileService.uploadIso progress events.
   * Data: 1 of 3 bytes (34%), then 10 bytes with no total (100%).
   */
  it('rounds the progress up and treats a missing total as complete', async () => {
    const { drop, send } = await renderManager();

    drop(file('tools.iso'));
    send('tools.iso', progress(1, 3));
    expect(screen.getByRole('progressbar')).toHaveTextContent('34%');

    send('tools.iso', progress(10));
    expect(screen.getByRole('progressbar')).toHaveTextContent('100%');
  });

  /**
   * Verifies: when uploads finish, their progress bars hide and the selector is refreshed once, 2 s after
   * the last one finished.
   * Interacts with: FileService.uploadIso completion, the selector's refresh (stub method).
   * Data: two files; both report progress, finish 1 s apart.
   */
  it('refreshes the selector after the uploads finish', async () => {
    const { drop, send, finish, selector, fixture } = await renderManager();

    drop(file('a.iso'), file('b.iso'));
    send('a.iso', progress(10, 100));
    send('b.iso', progress(10, 100));
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);

    finish('a.iso');
    await vi.advanceTimersByTimeAsync(1000);
    finish('b.iso');
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
    expect(screen.getByText('a.iso')).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(1999);
    expect(selector.refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    fixture.detectChanges();
    expect(selector.refresh).toHaveBeenCalledExactlyOnceWith(true);
  });

  /**
   * Verifies: at most three uploads run at once; the fourth starts when one finishes.
   * Interacts with: FileService.uploadIso.
   * Data: four files dropped together.
   */
  it('uploads at most three files at a time', async () => {
    const { fileApi, drop, finish } = await renderManager();

    drop(file('a.iso'), file('b.iso'), file('c.iso'), file('d.iso'));
    expect(fileApi.uploadIso.mock.calls.map(([, f]) => f.name)).toEqual(['a.iso', 'b.iso', 'c.iso']);

    finish('b.iso');
    expect(fileApi.uploadIso.mock.calls.map(([, f]) => f.name)).toEqual(['a.iso', 'b.iso', 'c.iso', 'd.iso']);
  });

  /**
   * Verifies: switching to another workspace clears the progress list, and new uploads go to the new
   * workspace.
   * Interacts with: the guid input (setInput), FileService.uploadIso.
   * Data: an upload in progress on ws-1, then guid ws-2 and a new drop.
   */
  it('clears the progress list and uploads to the new workspace when it changes', async () => {
    const { fileApi, drop, send, fixture, selector } = await renderManager();
    drop(file('a.iso'));
    send('a.iso', progress(10, 100));
    expect(screen.getByText('a.iso')).toBeInTheDocument();

    fixture.componentRef.setInput('guid', 'ws-2');
    fixture.detectChanges();

    expect(screen.queryByText('a.iso')).not.toBeInTheDocument();
    expect(selector.guid).toBe('ws-2');
    const next = file('b.iso');
    drop(next);
    expect(fileApi.uploadIso).toHaveBeenLastCalledWith('ws-2', next);
  });

  /**
   * Verifies: progress or a failure from an upload started in the previous workspace adds no row to the new
   * workspace's list.
   * Interacts with: the guid input (setInput), FileService.uploadIso (progress, then an error).
   * Data: a.iso and b.iso dropped on ws-1 with no progress yet, then guid ws-2; a.iso reports progress and b.iso fails.
   */
  it('keeps a previous workspace\'s uploads out of the new workspace\'s list', async () => {
    const { drop, send, fixture, uploads } = await renderManager();
    drop(file('a.iso'), file('b.iso'));

    fixture.componentRef.setInput('guid', 'ws-2');
    fixture.detectChanges();
    send('a.iso', progress(10, 100));
    uploads.get('b.iso')!.error(new HttpErrorResponse({ status: 500 }));
    fixture.detectChanges();

    expect(screen.queryByText('a.iso')).not.toBeInTheDocument();
    expect(screen.queryByText('b.iso')).not.toBeInTheDocument();
    expect(screen.queryByText('upload failed')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a file still queued when the workspace changes starts in the current workspace, and its row shows in
   * that workspace's list (current behavior: queued files go to the workspace shown when their turn comes).
   * Interacts with: the guid input (setInput), FileService.uploadIso (three uploads at a time).
   * Data: four files dropped on ws-1, then guid ws-2; a.iso finishes, so d.iso starts and fails.
   */
  it('shows a queued upload in the list of the workspace it starts in (current behavior)', async () => {
    const { fileApi, drop, finish, fixture, uploads } = await renderManager();
    drop(file('a.iso'), file('b.iso'), file('c.iso'), file('d.iso'));
    fixture.componentRef.setInput('guid', 'ws-2');
    fixture.detectChanges();

    finish('a.iso');
    // Current behavior.
    expect(fileApi.uploadIso).toHaveBeenLastCalledWith('ws-2', expect.objectContaining({ name: 'd.iso' }));
    uploads.get('d.iso')!.error(new HttpErrorResponse({ status: 500 }));
    fixture.detectChanges();

    expect(screen.getByText('d.iso')).toBeInTheDocument();
    expect(screen.getByText('upload failed')).toBeInTheDocument();
  });

  /**
   * Verifies: an upload that ends without having reported progress does not refresh the selector
   * (current behavior).
   * Interacts with: FileService.uploadIso completion, the selector's refresh (stub method).
   * Data: one file whose upload completes with no progress event.
   */
  it('does not refresh the selector after an upload that reported no progress (current behavior)', async () => {
    const { drop, finish, selector } = await renderManager();

    drop(file('tiny.iso'));
    finish('tiny.iso');
    await vi.advanceTimersByTimeAsync(2000);

    // Current behavior.
    expect(selector.refresh).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a failed upload marks its file failed without the error escaping, later drops still upload, and
   * a retry of the same file clears the mark once it reports progress.
   * Interacts with: FileService.uploadIso (errors), captureUnhandledRxErrors.
   * Data: the first upload fails with a 413 after reporting progress; a second file dropped afterwards that
   * fails before any progress; then the first file dropped again.
   */
  it('marks a failed upload and keeps uploading later drops', async () => {
    const errors = captureUnhandledRxErrors();
    const { fileApi, drop, send, uploads, fixture } = await renderManager();
    const failure = new HttpErrorResponse({ status: 413, statusText: 'Payload Too Large' });
    const tile = (name: string) => screen.getByText(name).closest('.file') as HTMLElement;

    drop(file('big.iso'));
    send('big.iso', progress(10, 100));
    uploads.get('big.iso')!.error(failure);
    fixture.detectChanges();
    await flush();

    expect(errors).toEqual([]);
    expect(within(tile('big.iso')).getByText('upload failed')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    drop(file('next.iso'));
    expect(fileApi.uploadIso).toHaveBeenCalledTimes(2);
    uploads.get('next.iso')!.error(failure);
    fixture.detectChanges();
    expect(within(tile('next.iso')).getByText('upload failed')).toBeInTheDocument();

    drop(file('big.iso'));
    send('big.iso', progress(20, 100));
    expect(within(tile('big.iso')).queryByText('upload failed')).not.toBeInTheDocument();
    expect(within(tile('big.iso')).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20');
    expect(errors).toEqual([]);
  });
});
