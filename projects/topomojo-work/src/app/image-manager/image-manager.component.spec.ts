// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { DocumentService } from '../api/document.service';
import { ImageFile } from '../api/gen/models';
import { ApiStub } from '../test-utils/api-stub';
import { fileList } from '../test-utils/file-list';
import { renderComponent } from '../test-utils/render-component';
import { ImageManagerComponent } from './image-manager.component';

const DOCS = 'http://test-api/docs';

function sized(name: string, type: string, size: number): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('ImageManagerComponent', () => {
  async function renderManager(images: ImageFile[] = []) {
    const documentApi = {
      listImages: vi.fn((_id: string) => of(images.map((i) => ({ ...i })))),
      uploadImage: vi.fn((_guid: string, file: File) => of<ImageFile>({ filename: file.name, url: '' })),
      deleteImage: vi.fn((_id: string, _filename: string) => of(null)),
    } satisfies ApiStub<DocumentService>;
    const added = vi.fn<(markdown: string) => void>();
    const result = await renderComponent(ImageManagerComponent, {
      imports: [FontAwesomeModule],
      providers: [{ provide: DocumentService, useValue: documentApi }],
      componentInputs: { guid: 'ws-1' },
      on: { added },
    });
    const zone = result.container.querySelector('.dropzone') as HTMLElement;
    const input = result.container.querySelector('input[type="file"]') as HTMLInputElement;
    const tile = (filename: string) => screen.getByTitle(filename).closest('.img') as HTMLElement;
    return { ...result, documentApi, added, zone, input, tile };
  }

  /**
   * Verifies: the workspace's images load once and show with their docs URL and file name.
   * Interacts with: DocumentService.listImages, ApiSettings.docs.
   * Data: guid ws-1; two images.
   */
  it('lists the workspace images from the docs host', async () => {
    const { documentApi } = await renderManager([
      { filename: 'net.png', url: '' },
      { filename: 'guide.pdf', url: '' },
    ]);

    expect(documentApi.listImages).toHaveBeenCalledExactlyOnceWith('ws-1');
    expect(screen.getAllByRole('img').map((img) => [img.getAttribute('src'), img.getAttribute('title')])).toEqual([
      [`${DOCS}/ws-1/net.png`, 'net.png'],
      [`${DOCS}/ws-1/guide.pdf`, 'guide.pdf'],
    ]);
    expect(screen.getByText(/drag images or pdf here/)).toBeInTheDocument();
  });

  /**
   * Verifies: a new workspace reloads the list with URLs under that workspace.
   * Interacts with: the guid input (setInput), DocumentService.listImages.
   * Data: guid ws-1, then ws-2.
   */
  it('reloads the images when the workspace changes', async () => {
    const { documentApi, fixture } = await renderManager([{ filename: 'net.png', url: '' }]);

    fixture.componentRef.setInput('guid', 'ws-2');
    fixture.detectChanges();

    expect(documentApi.listImages).toHaveBeenLastCalledWith('ws-2');
    expect(screen.getByRole('img')).toHaveAttribute('src', `${DOCS}/ws-2/net.png`);
  });

  /**
   * Verifies: hovering or focusing an image shows its Insert and Delete buttons, and leaving hides them.
   * Interacts with: the tile's mouseenter, mouseleave and focus handlers.
   * Data: one image.
   */
  it('shows the image actions on hover and focus', async () => {
    const { tile } = await renderManager([{ filename: 'net.png', url: '' }]);

    expect(screen.queryByRole('button', { name: 'Insert' })).not.toBeInTheDocument();
    await userEvent.hover(tile('net.png'));
    expect(within(tile('net.png')).getByRole('button', { name: 'Insert' })).toBeInTheDocument();
    expect(within(tile('net.png')).getByRole('button', { name: 'Delete' })).toBeInTheDocument();

    await userEvent.unhover(tile('net.png'));
    expect(screen.queryByRole('button', { name: 'Insert' })).not.toBeInTheDocument();

    fireEvent.focus(tile('net.png'));
    expect(within(tile('net.png')).getByRole('button', { name: 'Insert' })).toBeInTheDocument();
  });

  /**
   * Verifies: Insert emits image markdown for a picture and link markdown for a pdf.
   * Interacts with: the added output.
   * Data: a .PNG image and a .pdf.
   */
  it('emits image markdown for pictures and link markdown for other files', async () => {
    const user = userEvent.setup();
    const { added, tile } = await renderManager([
      { filename: 'NET.PNG', url: '' },
      { filename: 'guide.pdf', url: '' },
    ]);

    await user.hover(tile('NET.PNG'));
    await user.click(within(tile('NET.PNG')).getByRole('button', { name: 'Insert' }));
    await user.hover(tile('guide.pdf'));
    await user.click(within(tile('guide.pdf')).getByRole('button', { name: 'Insert' }));

    expect(added.mock.calls).toEqual([
      [`![NET.PNG](${DOCS}/ws-1/NET.PNG)`],
      [`[guide.pdf](${DOCS}/ws-1/guide.pdf)`],
    ]);
  });

  /**
   * Verifies: Delete removes the image on the server and from the list.
   * Interacts with: DocumentService.deleteImage.
   * Data: two images; the first deleted.
   */
  it('deletes an image', async () => {
    const user = userEvent.setup();
    const { documentApi, tile } = await renderManager([
      { filename: 'net.png', url: '' },
      { filename: 'map.png', url: '' },
    ]);

    await user.hover(tile('net.png'));
    await user.click(within(tile('net.png')).getByRole('button', { name: 'Delete' }));

    expect(documentApi.deleteImage).toHaveBeenCalledExactlyOnceWith('ws-1', 'net.png');
    expect(screen.queryByTitle('net.png')).not.toBeInTheDocument();
    expect(screen.getByTitle('map.png')).toBeInTheDocument();
  });

  /**
   * Verifies: browsing for files uploads only images and pdfs under the size limit, adds each upload to
   * the list and emits its markdown.
   * Interacts with: the hidden file input (user.upload), DocumentService.uploadImage, the added output.
   * Data: a png, a pdf, a text file, an svg and a 50 MB jpeg.
   */
  it('uploads the supported files chosen with Browse', async () => {
    const user = userEvent.setup();
    const { documentApi, added, input } = await renderManager();
    const png = sized('net.png', 'image/png', 1000);
    const pdf = sized('guide.pdf', 'application/pdf', 1000);

    await user.upload(input, [
      png,
      pdf,
      sized('notes.txt', 'text/plain', 10),
      sized('logo.svg', 'image/svg+xml', 10),
      sized('huge.jpeg', 'image/jpeg', 5e7),
    ]);

    expect(documentApi.uploadImage.mock.calls).toEqual([
      ['ws-1', png],
      ['ws-1', pdf],
    ]);
    expect(added.mock.calls).toEqual([[`![net.png](${DOCS}/ws-1/net.png)`], [`[guide.pdf](${DOCS}/ws-1/guide.pdf)`]]);
    expect(screen.getByTitle('net.png')).toHaveAttribute('src', `${DOCS}/ws-1/net.png`);
    expect(screen.getByTitle('guide.pdf')).toBeInTheDocument();
  });

  /**
   * Verifies: an image well over the 5MB the hint states still uploads, since the limit applied is
   * 50 MB (current behavior).
   * Interacts with: the hidden file input, DocumentService.uploadImage.
   * Data: a 20 MB png.
   */
  it('uploads images up to 50 MB (current behavior)', async () => {
    const user = userEvent.setup();
    const { documentApi, input } = await renderManager();
    const big = sized('big.png', 'image/png', 2e7);

    expect(screen.getByText(/5MB limit/)).toBeInTheDocument();
    await user.upload(input, big);

    // Current behavior; see the defects list.
    expect(documentApi.uploadImage).toHaveBeenCalledExactlyOnceWith('ws-1', big);
  });

  /**
   * Verifies: dragging over the manager highlights it, and dropping files uploads them, clears the
   * highlight and cancels the browser default.
   * Interacts with: the host dragenter, dragleave and drop listeners, DocumentService.uploadImage.
   * Data: a drop carrying one gif.
   */
  it('uploads dropped files and highlights while dragging', async () => {
    const { documentApi, added, zone, fixture } = await renderManager();
    const host = fixture.nativeElement as HTMLElement;
    const gif = sized('anim.gif', 'image/gif', 1000);

    fireEvent.dragEnter(host);
    expect(zone).toHaveClass('dropzone-active');
    fireEvent.dragLeave(host);
    expect(zone).not.toHaveClass('dropzone-active');
    fireEvent.dragOver(host);
    expect(zone).toHaveClass('dropzone-active');

    const notCancelled = fireEvent.drop(host, { dataTransfer: { files: fileList(gif) } });

    expect(notCancelled).toBe(false);
    expect(zone).not.toHaveClass('dropzone-active');
    expect(documentApi.uploadImage).toHaveBeenCalledExactlyOnceWith('ws-1', gif);
    expect(added).toHaveBeenCalledExactlyOnceWith(`![anim.gif](${DOCS}/ws-1/anim.gif)`);
    expect(screen.getByTitle('anim.gif')).toBeInTheDocument();
  });
});
