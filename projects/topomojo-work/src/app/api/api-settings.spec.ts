// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConfigService } from '../config.service';
import { getDefaultProviders } from '../test-utils/default-test-providers';
import { ApiSettings } from './api-settings';

describe('ApiSettings', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), ...getDefaultProviders([ApiSettings])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Loads settings.json with the given apphost, as the app initializer does. */
  function loadWith(apphost: string | undefined): ApiSettings {
    TestBed.inject(ConfigService).load().subscribe();
    http.expectOne('assets/settings.json').flush(apphost === undefined ? {} : { apphost });
    return TestBed.inject(ApiSettings);
  }

  /**
   * Verifies: the API and docs roots are the settings' apphost plus /api and /docs, without a doubled slash; an
   * empty apphost keeps them relative to the app's base href.
   * Interacts with: the real ConfigService (settings.json over HttpTestingController) and Angular's Location.
   * Data: apphost absolute, absolute with a trailing slash and a path, and empty.
   */
  it.each([
    ['https://topomojo.example', 'https://topomojo.example/api', 'https://topomojo.example/docs'],
    ['https://crucible.example/topomojo/', 'https://crucible.example/topomojo/api', 'https://crucible.example/topomojo/docs'],
    ['', 'api', 'docs'],
  ])('builds the API root from apphost "%s"', (apphost, api, docs) => {
    const settings = loadWith(apphost);

    expect(settings.api).toBe(api);
    expect(settings.docs).toBe(docs);
  });

  /**
   * Verifies: before settings.json overrides it, the build-time apphost (environment.ts, http://localhost:5000 in
   * the test build) is used.
   * Interacts with: the real ConfigService and environment settings.
   * Data: settings.json without an apphost.
   */
  it('keeps the build-time apphost when settings.json has none', () => {
    const settings = loadWith(undefined);

    expect(settings.api).toBe('http://localhost:5000/api');
    expect(settings.docs).toBe('http://localhost:5000/docs');
  });
});
