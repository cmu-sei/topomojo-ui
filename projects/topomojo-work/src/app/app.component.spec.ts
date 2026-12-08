// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AppComponent } from './app.component';
import { ClassificationBannerComponent } from './classification-banner/classification-banner.component';
import { ConfigService, Settings } from './config.service';
import { ThemeService } from './theme.service';
import { renderComponent } from './test-utils/render-component';
import { TEST_API } from './test-utils/default-test-providers';
import { activatedRouteStub } from './test-utils/activated-route';

describe('AppComponent', () => {
  const root = document.documentElement;

  afterEach(() => {
    root.style.removeProperty('--brand-color');
    root.style.removeProperty('--app-bg-image');
    root.classList.remove('has-bg-image');
    vi.unstubAllGlobals();
  });

  // jsdom has no CSS global; AppComponent calls CSS.supports() to validate the brand color.
  function stubCssSupports(supported: boolean) {
    const supports = vi.fn((_property: string, _value: string) => supported);
    vi.stubGlobal('CSS', { supports });
    return supports;
  }

  async function renderApp(settings: Partial<Settings> = {}, queryParams = {}) {
    const all = { oidc: {}, ...settings } as Settings;
    const theme = { setTheme: vi.fn() } satisfies Pick<ThemeService, 'setTheme'>;
    const route = activatedRouteStub(queryParams);
    const result = await renderComponent(AppComponent, {
      imports: [ClassificationBannerComponent],
      providers: [
        { provide: ConfigService, useValue: { settings: all, settings$: new BehaviorSubject<Settings>(all) } },
        { provide: ThemeService, useValue: theme },
        { provide: ActivatedRoute, useValue: route.route },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    return { ...result, http, theme, route };
  }

  /**
   * Verifies: the app shell renders the classification banner before the routed content.
   * Interacts with: real ClassificationBannerComponent, ConfigService (stubbed settings), the theme request.
   * Data: settings with no header bar.
   */
  it('should render the classification banner above the app content', async () => {
    const { container, http } = await renderApp();
    http.expectOne(`${TEST_API}/theme`).flush({});

    const banner = container.querySelector('app-classification-banner');
    const content = container.querySelector('.app-content');

    expect(banner).toBeInTheDocument();
    expect(content).toBeInTheDocument();
    expect(content!.querySelector('router-outlet')).toBeInTheDocument();
    expect(banner!.compareDocumentPosition(content!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  /**
   * Verifies: a brand color the browser accepts is set as --brand-color on <html>.
   * Interacts with: ConfigService.settings (stubbed), CSS.supports (stubbed: supported).
   * Data: brandColor #0a6e4f.
   */
  it('applies a valid brand color', async () => {
    const supports = stubCssSupports(true);
    const { http } = await renderApp({ brandColor: '#0a6e4f' });
    http.expectOne(`${TEST_API}/theme`).flush({ backgroundUrl: null });

    expect(supports.mock.calls).toEqual([['color', '#0a6e4f']]);
    expect(root.style.getPropertyValue('--brand-color')).toBe('#0a6e4f');
  });

  /**
   * Verifies: a brand color the browser rejects is ignored, keeping the built-in default.
   * Interacts with: ConfigService.settings (stubbed), CSS.supports (stubbed: unsupported).
   * Data: brandColor 'not-a-color'.
   */
  it('ignores a brand color the browser does not accept', async () => {
    stubCssSupports(false);
    const { http } = await renderApp({ brandColor: 'not-a-color' });
    http.expectOne(`${TEST_API}/theme`).flush({ backgroundUrl: null });

    expect(root.style.getPropertyValue('--brand-color')).toBe('');
  });

  /**
   * Verifies: with no brand color set, nothing is checked or applied.
   * Interacts with: ConfigService.settings (stubbed), CSS.supports (stubbed).
   * Data: no brandColor.
   */
  it('leaves the brand color alone when none is configured', async () => {
    const supports = stubCssSupports(true);
    const { http } = await renderApp();
    http.expectOne(`${TEST_API}/theme`).flush({ backgroundUrl: null });

    expect(supports).not.toHaveBeenCalled();
    expect(root.style.getPropertyValue('--brand-color')).toBe('');
  });

  /**
   * Verifies: a ?theme= query parameter is passed to ThemeService.setTheme, now and when it changes.
   * Interacts with: ActivatedRoute.queryParamMap (activatedRouteStub), ThemeService.setTheme (stubbed).
   * Data: ?theme=dark-theme at load, then ?theme=light-theme.
   */
  it('sets the theme from the theme query parameter', async () => {
    const { http, theme, route } = await renderApp({}, { theme: 'dark-theme' });
    http.expectOne(`${TEST_API}/theme`).flush({ backgroundUrl: null });

    route.setQueryParams({ theme: 'light-theme' });

    expect(theme.setTheme.mock.calls).toEqual([['dark-theme'], ['light-theme']]);
  });

  /**
   * Verifies: without a theme query parameter the saved or OS theme is left alone.
   * Interacts with: ActivatedRoute.queryParamMap (activatedRouteStub), ThemeService.setTheme (stubbed).
   * Data: ?view=list only.
   */
  it('leaves the theme alone without a theme query parameter', async () => {
    const { http, theme } = await renderApp({}, { view: 'list' });
    http.expectOne(`${TEST_API}/theme`).flush({ backgroundUrl: null });

    expect(theme.setTheme).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a background image from the API's /theme is set as --app-bg-image and flags <html> with has-bg-image.
   * Interacts with: HttpTestingController (GET <api>/theme).
   * Data: backgroundUrl https://cdn.spec/bg.png.
   */
  it('applies the background image from the theme endpoint', async () => {
    const { http } = await renderApp();

    const req = http.expectOne(`${TEST_API}/theme`);
    expect(req.request.method).toBe('GET');
    req.flush({ backgroundUrl: 'https://cdn.spec/bg.png' });

    expect(root.style.getPropertyValue('--app-bg-image')).toBe('url("https://cdn.spec/bg.png")');
    expect(root).toHaveClass('has-bg-image');
  });

  /**
   * Verifies: no background image clears --app-bg-image to none and removes has-bg-image.
   * Interacts with: HttpTestingController (GET <api>/theme).
   * Data: has-bg-image already on <html>; the API answers backgroundUrl null.
   */
  it('clears the background when the theme has no image', async () => {
    root.classList.add('has-bg-image');
    const { http } = await renderApp();

    http.expectOne(`${TEST_API}/theme`).flush({ backgroundUrl: null });

    expect(root.style.getPropertyValue('--app-bg-image')).toBe('none');
    expect(root).not.toHaveClass('has-bg-image');
  });

  /**
   * Verifies: a failed /theme request falls back to no background.
   * Interacts with: HttpTestingController (GET <api>/theme answers 500).
   * Data: has-bg-image and a background already set on <html>.
   */
  it('falls back to no background when the theme request fails', async () => {
    root.classList.add('has-bg-image');
    root.style.setProperty('--app-bg-image', 'url("old.png")');
    const { http } = await renderApp();

    http.expectOne(`${TEST_API}/theme`).flush('down', { status: 500, statusText: 'Server Error' });

    expect(root.style.getPropertyValue('--app-bg-image')).toBe('none');
    expect(root).not.toHaveClass('has-bg-image');
  });
});
