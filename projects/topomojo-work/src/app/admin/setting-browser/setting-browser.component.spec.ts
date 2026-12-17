// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { Observable, of, Subject, throwError } from 'rxjs';
import { AdminService, ThemeInfo } from '../../api/admin.service';
import { ApiStub } from '../../test-utils/api-stub';
import { fakeObjectUrls } from '../../test-utils/object-url';
import { renderComponent } from '../../test-utils/render-component';
import { SettingBrowserComponent } from './setting-browser.component';

const png = (name = 'bg.png', bytes = 16) => new File([new Uint8Array(bytes)], name, { type: 'image/png' });

describe('SettingBrowserComponent', () => {
  afterEach(() => {
    const root = document.documentElement;
    root.style.removeProperty('--app-bg-image');
    root.classList.remove('has-bg-image');
  });

  interface Replies {
    getTheme?: () => Observable<ThemeInfo>;
    uploadBackground?: (file: File) => Observable<ThemeInfo>;
    clearBackground?: () => Observable<ThemeInfo>;
  }

  async function renderSettings(replies: Replies = {}) {
    const adminApi = {
      getTheme: vi.fn(replies.getTheme ?? (() => of<ThemeInfo>({ backgroundUrl: null }))),
      uploadBackground: vi.fn(replies.uploadBackground ?? ((_f: File) => of<ThemeInfo>({ backgroundUrl: 'http://test-api/bg/new.png' }))),
      clearBackground: vi.fn(replies.clearBackground ?? (() => of<ThemeInfo>({ backgroundUrl: null }))),
    } satisfies ApiStub<AdminService>;
    const result = await renderComponent(SettingBrowserComponent, {
      imports: [FontAwesomeModule, TooltipModule],
      providers: [{ provide: AdminService, useValue: adminApi }],
    });
    return { ...result, adminApi };
  }

  const preview = () => screen.getByRole('img', { name: /background/ });
  const input = () => screen.getByLabelText('Upload background image') as HTMLInputElement;

  /**
   * Verifies: the saved background is shown in the preview and applied to the page.
   * Interacts with: AdminService.getTheme, document.documentElement.
   * Data: backgroundUrl http://test-api/bg/saved.png.
   */
  it('previews and applies the saved background', async () => {
    await renderSettings({ getTheme: () => of({ backgroundUrl: 'http://test-api/bg/saved.png' }) });

    expect(preview()).toHaveAccessibleName('Selected background preview');
    expect(preview().style.backgroundImage).toBe('url("http://test-api/bg/saved.png")');
    expect(document.documentElement.style.getPropertyValue('--app-bg-image')).toBe('url("http://test-api/bg/saved.png")');
    expect(document.documentElement).toHaveClass('has-bg-image');
  });

  /**
   * Verifies: with no saved background the preview says so and the page has none.
   * Interacts with: AdminService.getTheme, document.documentElement.
   * Data: backgroundUrl null.
   */
  it('says no background is selected when none is saved', async () => {
    await renderSettings();

    expect(preview()).toHaveAccessibleName('No background selected');
    expect(preview()).toHaveTextContent('No background selected');
    expect(document.documentElement.style.getPropertyValue('--app-bg-image')).toBe('none');
    expect(document.documentElement).not.toHaveClass('has-bg-image');
  });

  /**
   * Verifies: a failed theme load shows its status.
   * Interacts with: AdminService.getTheme (fails).
   * Data: a 500.
   */
  it('reports a failed theme load', async () => {
    await renderSettings({ getTheme: () => throwError(() => new HttpErrorResponse({ status: 500 })) });

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load theme settings (500).');
  });

  /**
   * Verifies: uploading an image sends it, shows and applies the URL the API returns, frees the local
   * preview URL and clears the file input.
   * Interacts with: the file input, AdminService.uploadBackground, URL.createObjectURL/revokeObjectURL (fakeObjectUrls).
   * Data: bg.png; the API returns http://test-api/bg/new.png.
   */
  it('uploads an image and applies the saved background', async () => {
    const urls = fakeObjectUrls();
    const { adminApi } = await renderSettings();
    const file = png();

    await userEvent.setup().upload(input(), file);

    expect(adminApi.uploadBackground).toHaveBeenCalledWith(file);
    expect(urls.createObjectURL).toHaveBeenCalledWith(file);
    expect(urls.revokeObjectURL).toHaveBeenCalledWith('blob:test/1');
    expect(preview().style.backgroundImage).toBe('url("http://test-api/bg/new.png")');
    expect(document.documentElement).toHaveClass('has-bg-image');
    expect(input().value).toBe('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a file that is not an image is refused before any upload.
   * Interacts with: the file input (accept ignored), AdminService.uploadBackground.
   * Data: notes.txt of type text/plain.
   */
  it('refuses a file that is not an image', async () => {
    const { adminApi } = await renderSettings();

    await userEvent.setup({ applyAccept: false }).upload(input(), new File(['hi'], 'notes.txt', { type: 'text/plain' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Please choose an image file.');
    expect(adminApi.uploadBackground).not.toHaveBeenCalled();
  });

  /**
   * Verifies: an image over 5 MB is refused before any upload.
   * Interacts with: the file input, AdminService.uploadBackground.
   * Data: a 5 MB + 1 byte PNG.
   */
  it('refuses an image over 5 MB', async () => {
    const { adminApi } = await renderSettings();

    await userEvent.setup().upload(input(), png('huge.png', 5 * 1024 * 1024 + 1));

    expect(screen.getByRole('alert')).toHaveTextContent('Image is too large. Please use an image under 5MB.');
    expect(adminApi.uploadBackground).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a failed upload reports its status, puts the preview back to the saved background (or none) and
   * frees the local image's object URL.
   * Interacts with: AdminService.uploadBackground (fails), URL.createObjectURL/revokeObjectURL (fakeObjectUrls).
   * Data: bg.png; a 413 Payload Too Large; no saved background, then saved.png.
   */
  it.each([
    { saved: null, background: 'none', name: 'No background selected' },
    { saved: 'http://test-api/bg/saved.png', background: 'url("http://test-api/bg/saved.png")', name: 'Selected background preview' },
  ])('restores the saved preview after a failed upload (saved: $saved)', async ({ saved, background, name }) => {
    const urls = fakeObjectUrls();
    await renderSettings({
      getTheme: () => of({ backgroundUrl: saved }),
      uploadBackground: () => throwError(() => new HttpErrorResponse({ status: 413, statusText: 'Payload Too Large' })),
    });

    await userEvent.setup().upload(input(), png());

    expect(screen.getByRole('alert')).toHaveTextContent('Upload failed (413 Payload Too Large).');
    expect(preview().style.backgroundImage).toBe(background);
    expect(preview()).toHaveAccessibleName(name);
    expect(document.documentElement.style.getPropertyValue('--app-bg-image')).toBe(background);
    expect(urls.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:test/1');
  });

  /**
   * Verifies: when a second upload fails after the first succeeded, the preview shows the first upload's saved
   * background, the one applied to the page, not the first image's freed local URL.
   * Interacts with: AdminService.uploadBackground (two held-back replies), URL.createObjectURL/revokeObjectURL
   * (fakeObjectUrls), document.documentElement.
   * Data: a.png picked, then b.png while a.png uploads; a.png saves as a.png on the server, then b.png fails with 500.
   */
  it('restores the last saved background when an overlapping upload fails', async () => {
    fakeObjectUrls();
    const replies = [new Subject<ThemeInfo>(), new Subject<ThemeInfo>()];
    const user = userEvent.setup();
    const { fixture } = await renderSettings({ uploadBackground: () => replies.shift()! });
    const [first, second] = replies;

    await user.upload(input(), png('a.png'));
    await user.upload(input(), png('b.png'));
    first.next({ backgroundUrl: 'http://test-api/bg/a.png' });
    second.error(new HttpErrorResponse({ status: 500, statusText: 'Server Error' }));
    fixture.detectChanges();

    expect(preview().style.backgroundImage).toBe('url("http://test-api/bg/a.png")');
    expect(document.documentElement.style.getPropertyValue('--app-bg-image')).toBe('url("http://test-api/bg/a.png")');
  });

  /**
   * Verifies: a background cleared while an upload is running stays cleared when that upload fails.
   * Interacts with: AdminService.uploadBackground (held back, then fails), AdminService.clearBackground.
   * Data: a saved background; bg.png picked, Clear clicked, then the upload fails with 500.
   */
  it('keeps a background cleared during an upload when the upload fails', async () => {
    fakeObjectUrls();
    const reply = new Subject<ThemeInfo>();
    const user = userEvent.setup();
    const { fixture } = await renderSettings({
      getTheme: () => of({ backgroundUrl: 'http://test-api/bg/saved.png' }),
      uploadBackground: () => reply,
    });

    await user.upload(input(), png());
    await user.click(screen.getByRole('button', { name: 'Remove the custom background and return to the default.' }));
    reply.error(new HttpErrorResponse({ status: 500, statusText: 'Server Error' }));
    fixture.detectChanges();

    expect(preview()).toHaveAccessibleName('No background selected');
    expect(document.documentElement).not.toHaveClass('has-bg-image');
  });

  /**
   * Verifies: Clear background removes the saved background from the preview and the page.
   * Interacts with: AdminService.clearBackground, document.documentElement.
   * Data: a saved background, then clear returns backgroundUrl null.
   */
  it('clears the background', async () => {
    const user = userEvent.setup();
    const { adminApi } = await renderSettings({ getTheme: () => of({ backgroundUrl: 'http://test-api/bg/saved.png' }) });

    await user.click(screen.getByRole('button', { name: 'Remove the custom background and return to the default.' }));

    expect(adminApi.clearBackground).toHaveBeenCalledTimes(1);
    expect(preview()).toHaveAccessibleName('No background selected');
    expect(document.documentElement.style.getPropertyValue('--app-bg-image')).toBe('none');
    expect(document.documentElement).not.toHaveClass('has-bg-image');
  });

  /**
   * Verifies: a failed clear reports its status and keeps the background.
   * Interacts with: AdminService.clearBackground (fails).
   * Data: a saved background; a 500 Server Error.
   */
  it('reports a failed clear and keeps the background', async () => {
    const user = userEvent.setup();
    await renderSettings({
      getTheme: () => of({ backgroundUrl: 'http://test-api/bg/saved.png' }),
      clearBackground: () => throwError(() => new HttpErrorResponse({ status: 500, statusText: 'Server Error' })),
    });

    await user.click(screen.getByRole('button', { name: 'Remove the custom background and return to the default.' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Could not clear background (500 Server Error).');
    expect(preview()).toHaveAccessibleName('Selected background preview');
    expect(document.documentElement).toHaveClass('has-bg-image');
  });
});
