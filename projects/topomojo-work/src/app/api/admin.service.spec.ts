// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { AdminService } from './admin.service';

interface Endpoint {
  name: string;
  call: (api: AdminService) => Observable<unknown>;
  method: string;
  url: string;
  body: unknown;
}

const RESPONSE = { id: 'response-1' };

describe('AdminService', () => {
  let api: AdminService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([AdminService]) });
    api = TestBed.inject(AdminService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: each endpoint sends its method, its URL under ApiSettings.api and its body, and passes the response
   * through; export sends the ids (the subclass's export, not the base's empty body).
   * Interacts with: the real AdminService and GeneratedAdminService over HttpTestingController, the ApiSettings
   * stub (TEST_API).
   * Data: an announcement, workspace ids 1 and 2, a log timestamp.
   */
  it.each<Endpoint>([
    { name: 'loadVersion', call: (a) => a.loadVersion(), method: 'GET', url: `${TEST_API}/version`, body: null },
    { name: 'createAnnouncement', call: (a) => a.createAnnouncement('Maintenance at 5'), method: 'POST', url: `${TEST_API}/admin/announce`, body: 'Maintenance at 5' },
    { name: 'export', call: (a) => a.export([1, 2]), method: 'POST', url: `${TEST_API}/admin/export`, body: [1, 2] },
    { name: 'import', call: (a) => a.import(), method: 'GET', url: `${TEST_API}/admin/import`, body: null },
    { name: 'listConnections', call: (a) => a.listConnections(), method: 'GET', url: `${TEST_API}/admin/live`, body: null },
    { name: 'cleanup', call: (a) => a.cleanup(), method: 'POST', url: `${TEST_API}/admin/janitor`, body: null },
    { name: 'getlog', call: (a) => a.getlog('2026-06-01T12:00:00Z'), method: 'GET', url: `${TEST_API}/admin/log?since=2026-06-01T12:00:00Z`, body: null },
    { name: 'getTheme', call: (a) => a.getTheme(), method: 'GET', url: `${TEST_API}/theme`, body: null },
    { name: 'clearBackground', call: (a) => a.clearBackground(), method: 'DELETE', url: `${TEST_API}/admin/background`, body: null },
    { name: 'getTemplateSources', call: (a) => a.getTemplateSources(), method: 'GET', url: `${TEST_API}/admin/template-sources`, body: null },
    { name: 'getCapacity', call: (a) => a.getCapacity(), method: 'GET', url: `${TEST_API}/admin/capacity`, body: null },
  ])('$name sends $method $url', ({ call, method, url, body }) => {
    const responses = recordEmissions(call(api));

    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(body);
    req.flush(RESPONSE);

    expect(responses).toEqual([RESPONSE]);
  });

  /**
   * Verifies: uploadBackground posts the image as the form field `file`, with its name.
   * Interacts with: HttpTestingController, FormData.
   * Data: bg.png.
   */
  it('uploads the background image as form data', () => {
    const file = new File(['png'], 'bg.png', { type: 'image/png' });
    const responses = recordEmissions(api.uploadBackground(file));

    const req = http.expectOne(`${TEST_API}/admin/background`);
    expect(req.request.method).toBe('POST');
    const sent = (req.request.body as FormData).get('file') as File;
    expect(sent.name).toBe('bg.png');
    expect(sent.type).toBe('image/png');
    req.flush({ backgroundUrl: '/api/theme/background' });

    expect(responses).toEqual([{ backgroundUrl: '/api/theme/background' }]);
  });

  /**
   * Verifies: getAllIsos maps every ISO path to a file named by its last segment, and an answer without isos to
   * an empty list.
   * Interacts with: HttpTestingController.
   * Data: two ISO paths; then an empty answer.
   */
  it('lists all ISOs with display names', () => {
    const all = recordEmissions(api.getAllIsos());
    http.expectOne(`${TEST_API}/admin/isos`).flush({ iso: ['iso/global/a.iso', 'iso/ws-1/b.iso'] });
    const none = recordEmissions(api.getAllIsos());
    http.expectOne(`${TEST_API}/admin/isos`).flush({});

    expect(all).toEqual([[
      { path: 'iso/global/a.iso', display: 'a.iso' },
      { path: 'iso/ws-1/b.iso', display: 'b.iso' },
    ]]);
    expect(none).toEqual([[]]);
  });

  describe('getFeatures', () => {
    beforeEach(() => {
      // The retry delay is an rxjs timer, which schedules on setInterval.
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    /**
     * Verifies: the features are fetched once and shared with every later caller.
     * Interacts with: HttpTestingController.
     * Data: features { templateSources: true }; two callers.
     */
    it('fetches the features once and shares them', () => {
      const first = recordEmissions(api.getFeatures());
      http.expectOne(`${TEST_API}/admin/features`).flush({ templateSources: true });
      const second = recordEmissions(api.getFeatures());

      expect(first).toEqual([{ templateSources: true }]);
      expect(second).toEqual([{ templateSources: true }]);
    });

    /**
     * Verifies: an API without the features endpoint (404) has every feature off, without a retry, and the answer
     * is kept.
     * Interacts with: HttpTestingController, fake timers.
     * Data: the features endpoint answers 404.
     */
    it('turns every feature off on a 404 and keeps that answer', async () => {
      const first = recordEmissions(api.getFeatures());
      http.expectOne(`${TEST_API}/admin/features`).flush('', { status: 404, statusText: 'Not Found' });
      await vi.advanceTimersByTimeAsync(5_000);
      const second = recordEmissions(api.getFeatures());

      expect(first).toEqual([{ templateSources: false }]);
      expect(second).toEqual([{ templateSources: false }]);
    });

    /**
     * Verifies: other errors are retried twice, one second apart; if all fail every feature is off, and the next
     * caller asks the API again.
     * Interacts with: HttpTestingController, fake timers.
     * Data: the features endpoint answers 500 three times, then 200.
     */
    it('retries other errors twice and asks again on the next call', async () => {
      const first = recordEmissions(api.getFeatures());
      const fail = () =>
        http.expectOne(`${TEST_API}/admin/features`).flush('', { status: 500, statusText: 'Server Error' });

      fail();
      await vi.advanceTimersByTimeAsync(999);
      http.expectNone(`${TEST_API}/admin/features`);
      await vi.advanceTimersByTimeAsync(1);
      fail();
      await vi.advanceTimersByTimeAsync(1_000);
      fail();
      expect(first).toEqual([{ templateSources: false }]);

      const second = recordEmissions(api.getFeatures());
      http.expectOne(`${TEST_API}/admin/features`).flush({ templateSources: true });
      expect(second).toEqual([{ templateSources: true }]);
    });
  });
});
