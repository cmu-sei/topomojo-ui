// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { Component } from '@angular/core';
import { fireEvent, screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { fileList } from '../test-utils/file-list';
import { renderComponent } from '../test-utils/render-component';
import { DropzoneComponent } from './dropzone.component';

// A host with an empty template, given its real one through overrideTemplate, to project content. It is
// declared beside DropzoneComponent, so the override compiles in that module's scope.
@Component({ template: '', standalone: false })
class HostComponent {}

describe('DropzoneComponent', () => {
  async function renderDropzone() {
    const dropped = vi.fn<(files: File[]) => void>();
    const result = await renderComponent(DropzoneComponent, { on: { dropped } });
    const zone = result.container.querySelector('.dropzone') as HTMLElement;
    return { ...result, dropped, zone };
  }

  const isoA = new File(['a'], 'tools.iso', { type: 'application/octet-stream' });
  const isoB = new File(['bb'], 'data.zip', { type: 'application/zip' });

  /**
   * Verifies: choosing files with the Browse input emits them, as an array, on `dropped`.
   * Interacts with: the hidden multiple file input (user.upload).
   * Data: two files.
   */
  it('emits the files chosen with Browse', async () => {
    const user = userEvent.setup();
    const { dropped, container } = await renderDropzone();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    expect(input).toHaveAttribute('multiple');
    expect(screen.getByText('Browse')).toBeInTheDocument();
    await user.upload(input, [isoA, isoB]);

    expect(dropped).toHaveBeenCalledExactlyOnceWith([isoA, isoB]);
  });

  /**
   * Verifies: dragging over the component highlights the zone, and leaving removes the highlight.
   * Interacts with: the host dragenter, dragover and dragleave listeners.
   * Data: dragenter, dragleave, then dragover.
   */
  it('highlights the zone while files are dragged over it', async () => {
    const { zone, fixture } = await renderDropzone();
    const host = fixture.nativeElement as HTMLElement;
    expect(zone).not.toHaveClass('dropzone-active');

    fireEvent.dragEnter(host);
    expect(zone).toHaveClass('dropzone-active');

    fireEvent.dragLeave(host);
    expect(zone).not.toHaveClass('dropzone-active');

    fireEvent.dragOver(host);
    expect(zone).toHaveClass('dropzone-active');
  });

  /**
   * Verifies: dropping files emits them on `dropped`, clears the highlight and cancels the browser's
   * default (opening the file).
   * Interacts with: the host drop listener.
   * Data: a drop carrying two files after a dragenter.
   */
  it('emits dropped files and clears the highlight', async () => {
    const { dropped, zone, fixture } = await renderDropzone();
    const host = fixture.nativeElement as HTMLElement;
    fireEvent.dragEnter(host);

    const notCancelled = fireEvent.drop(host, { dataTransfer: { files: fileList(isoA, isoB) } });

    expect(notCancelled).toBe(false);
    expect(dropped).toHaveBeenCalledExactlyOnceWith([isoA, isoB]);
    expect(zone).not.toHaveClass('dropzone-active');
  });

  /**
   * Verifies: a drop with no data transfer emits an empty list.
   * Interacts with: the host drop listener.
   * Data: a drop event without dataTransfer.
   */
  it('emits an empty list for a drop without files', async () => {
    const { dropped, fixture } = await renderDropzone();

    fireEvent.drop(fixture.nativeElement as HTMLElement);

    expect(dropped).toHaveBeenCalledExactlyOnceWith([]);
  });

  /**
   * Verifies: content placed inside the component is projected into the zone.
   * Interacts with: ng-content.
   * Data: a host template with a small hint inside app-dropzone.
   */
  it('projects its content into the zone', async () => {
    const { container } = await renderComponent(HostComponent, {
      declarations: [HostComponent, DropzoneComponent],
      configureTestBed: (tb) =>
        tb.overrideTemplate(HostComponent, '<app-dropzone><small>or drag files here.</small></app-dropzone>'),
    });

    const hint = screen.getByText('or drag files here.');
    expect(container.querySelector('.dropzone')).toContainElement(hint);
  });
});
