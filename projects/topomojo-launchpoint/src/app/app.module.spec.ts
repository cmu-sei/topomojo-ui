// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  getPlatform,
  NgModule,
  NgModuleRef,
  provideZoneChangeDetection,
} from '@angular/core';
import {
  HttpBackend,
  HttpErrorResponse,
  HttpEvent,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import exampleSettings from 'projects/topomojo-work/src/assets/example-settings.json';
import { AppComponent } from './app.component';
import { AppModule } from './app.module';
import { SETTINGS_URL } from './classification-banner/classification-banner.component';

/**
 * Serves the work app's tracked example settings for the banner's settings
 * request (the launchpoint reads the main app's settings.json). Every other
 * request fails with a 404. The ignored, machine-specific settings.json is
 * never read.
 */
class AssetsBackend implements HttpBackend {
  static requests: string[] = [];

  handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    AssetsBackend.requests.push(`${req.method} ${req.url}`);
    if (req.url === SETTINGS_URL) {
      return of(new HttpResponse({ status: 200, url: req.url, body: structuredClone(exampleSettings) }));
    }
    return throwError(() => new HttpErrorResponse({ status: 404, statusText: 'Not Found', url: req.url }));
  }
}

/** AppModule with the test backend; its own providers win over the ones AppModule imports. */
@NgModule({
  imports: [AppModule],
  providers: [{ provide: HttpBackend, useClass: AssetsBackend }],
})
class TestAppModule {
  ngDoBootstrap(appRef: ApplicationRef): void {
    appRef.bootstrap(AppComponent);
  }
}

describe('Launchpoint AppModule', () => {
  let moduleRef: NgModuleRef<TestAppModule> | undefined;
  let host: HTMLElement;
  let base: HTMLBaseElement;

  beforeEach(() => {
    // AppComponent's clock, its action streams (asyncScheduler) and its 30-minute login refresh are rxjs
    // intervals, and the last one is never unsubscribed; fake intervals are dropped after the test.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    AssetsBackend.requests = [];
    // index.html's <base href="/">: ApiService reads it through PlatformLocation. (Angular caches the element it
    // finds; only these root tests use the browser PlatformLocation.)
    base = document.createElement('base');
    base.setAttribute('href', '/');
    document.head.appendChild(base);
    host = document.createElement('app-root');
    document.body.appendChild(host);
  });

  afterEach(() => {
    moduleRef?.destroy();
    moduleRef = undefined;
    host.remove();
    base.remove();
    vi.useRealTimers();
  });

  /** Starts AppModule as main.ts does (bootstrapModule with zone change detection), on the test platform. */
  async function bootstrap(): Promise<NgModuleRef<TestAppModule>> {
    moduleRef = await getPlatform()!.bootstrapModule(TestAppModule, {
      applicationProviders: [provideZoneChangeDetection()],
    });
    await moduleRef.injector.get(ApplicationRef).whenStable();
    return moduleRef;
  }

  /**
   * Verifies: the real launchpoint AppModule starts in dev mode with no console error (no NG0800, no missing
   * provider), the banner requests the main app's settings, and once the clock ticks the page without launch
   * parameters shows the join form. This test does not check zone change detection (step 3 adds that check).
   * Interacts with: the real AppModule and every provider it imports, an HttpBackend serving the work app's
   * src/assets/example-settings.json, fake intervals.
   * Data: no query parameters; the tracked example-settings.json.
   */
  it('starts the app and shows the join form', async () => {
    const ref = await bootstrap();

    expect(AssetsBackend.requests).toEqual([`GET ${SETTINGS_URL}`]);
    expect(host.querySelector('app-spinner')).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(0);
    ref.injector.get(ApplicationRef).tick();

    expect(host.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(host).toHaveTextContent('To join an existing gamespace, submit the following information:');
  });

  /**
   * Verifies: the launchpoint's route table is empty on purpose: it is one page driven by query parameters.
   * Interacts with: the real AppModule (RouterModule.forRoot([])) via Router.config.
   * Data: the tracked example-settings.json.
   */
  it('has an empty route table', async () => {
    const ref = await bootstrap();

    expect(ref.injector.get(Router).config).toEqual([]);
  });
});
