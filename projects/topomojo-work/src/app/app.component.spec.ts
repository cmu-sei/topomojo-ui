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
  afterEach(() => {
    const root = document.documentElement;
    root.style.removeProperty('--brand-color');
    root.style.removeProperty('--app-bg-image');
    root.classList.remove('has-bg-image');
  });

  async function renderApp(settings: Partial<Settings> = {}, queryParams = {}) {
    const all = { oidc: {}, ...settings } as Settings;
    const theme = { setTheme: vi.fn() } satisfies Pick<ThemeService, 'setTheme'>;
    const result = await renderComponent(AppComponent, {
      imports: [ClassificationBannerComponent],
      providers: [
        { provide: ConfigService, useValue: { settings: all, settings$: new BehaviorSubject<Settings>(all) } },
        { provide: ThemeService, useValue: theme },
        { provide: ActivatedRoute, useValue: activatedRouteStub(queryParams).route },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    return { ...result, http, theme };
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
});
