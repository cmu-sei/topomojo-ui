// Copyright 2026 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { renderComponent } from '../test-utils/render-component';
import { ClassificationBannerComponent, SETTINGS_URL } from './classification-banner.component';

// The real crucible-common header bar renders the banner. jsdom's window is not framed, so the library
// shows it (Karma's iframe needed a substitute document here; work's banner spec covers the framed case).
describe('Launchpoint ClassificationBannerComponent', () => {
  let http: HttpTestingController;

  async function renderBanner() {
    const result = await renderComponent(ClassificationBannerComponent);
    http = TestBed.inject(HttpTestingController);
    return result;
  }

  async function settle(fixture: Awaited<ReturnType<typeof renderBanner>>['fixture']) {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /**
   * Verifies: the banner reads the main app's settings.json (one level above the launchpoint's base href) and
   * shows its classification text.
   * Interacts with: the real ComnHeaderBarComponent, HttpClient over HttpTestingController.
   * Data: HeaderBarSettings enabled with 'UNCLASSIFIED // TRAINING'.
   */
  it('reads the main app settings and shows the configured text', async () => {
    const { fixture } = await renderBanner();
    const req = http.expectOne(SETTINGS_URL);
    expect(req.request.method).toBe('GET');
    expect(SETTINGS_URL).toBe('../assets/settings.json');
    req.flush({
      HeaderBarSettings: { enabled: true, classification_text: 'UNCLASSIFIED // TRAINING' }
    });
    await settle(fixture);

    expect(fixture.nativeElement.textContent).toContain('UNCLASSIFIED // TRAINING');
  });

  /**
   * Verifies: a missing settings file (404) leaves the banner empty, with no error logged.
   * Interacts with: the real ComnHeaderBarComponent, HttpClient over HttpTestingController.
   * Data: settings.json answers 404.
   */
  it('shows nothing when the settings are missing', async () => {
    const { fixture } = await renderBanner();
    http.expectOne(SETTINGS_URL).flush('', { status: 404, statusText: 'Not Found' });
    await settle(fixture);

    expect(fixture.nativeElement.textContent.trim()).toBe('');
  });

  /**
   * Verifies: settings without a HeaderBarSettings block, or with the banner disabled, show nothing.
   * Interacts with: the real ComnHeaderBarComponent, HttpClient over HttpTestingController.
   * Data: a settings file with no HeaderBarSettings; one with enabled false and text set.
   */
  it.each([
    ['no HeaderBarSettings block', { appname: 'TopoMojo' }],
    ['the banner disabled', { HeaderBarSettings: { enabled: false, classification_text: 'UNCLASSIFIED' } }],
  ])('shows nothing with %s', async (_label, body) => {
    const { fixture } = await renderBanner();
    http.expectOne(SETTINGS_URL).flush(body);
    await settle(fixture);

    expect(fixture.nativeElement.querySelector('.message-bar')).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('');
  });
});
