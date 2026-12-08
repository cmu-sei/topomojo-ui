// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { Observable } from 'rxjs';
import { ConsolesApiService } from './consoles-api.service';
import { VmOperationTypeEnum } from './consoles-api.models';
import { getDefaultProviders, TEST_API } from './test-utils/default-test-providers';
import { recordEmissions } from './test-utils/record-emissions';

describe('ConsolesApiService', () => {
  let service: ConsolesApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([ConsolesApiService]) });
    service = TestBed.inject(ConsolesApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  /**
   * Verifies: the service addresses the API root from ApiSettings.
   * Interacts with: ApiSettings (default stub).
   * Data: ApiSettings.api is TEST_API.
   */
  it('uses the API root from the settings', () => {
    expect(service.url).toBe(TEST_API);
  });

  /**
   * Verifies: each method sends its request to its endpoint with the method and body it should, and returns
   * the response body.
   * Interacts with: HttpClient over HttpTestingController.
   * Data: VM vm-1, console request vm1#iso1, handoff token abc.
   */
  it.each([
    { method: 'redeem', call: (s: ConsolesApiService) => s.redeem('abc'), verb: 'POST', path: '/user/login?ticket=abc', body: {} },
    { method: 'ticket', call: (s: ConsolesApiService) => s.ticket({ name: 'vm1', sessionId: 'iso1' }), verb: 'GET', path: '/vm-console/vm1%23iso1', body: null },
    {
      method: 'power',
      call: (s: ConsolesApiService) => s.power({ id: 'vm-1', type: VmOperationTypeEnum.start }),
      verb: 'PUT', path: '/vm', body: { id: 'vm-1', type: 'start' },
    },
    {
      method: 'update',
      call: (s: ConsolesApiService) => s.update('vm-1', { key: 'net', value: 'lan:1' }),
      verb: 'PUT', path: '/vm/vm-1/change', body: { key: 'net', value: 'lan:1' },
    },
    {
      method: 'answer',
      call: (s: ConsolesApiService) => s.answer('vm-1', { questionId: 'q1', choiceKey: 'yes' }),
      verb: 'PUT', path: '/vm/vm-1/answer', body: { questionId: 'q1', choiceKey: 'yes' },
    },
    { method: 'isos', call: (s: ConsolesApiService) => s.isos('vm-1'), verb: 'GET', path: '/vm/vm-1/isos', body: null },
    { method: 'nets', call: (s: ConsolesApiService) => s.nets('vm-1'), verb: 'GET', path: '/vm/vm-1/nets', body: null },
    { method: 'ping', call: (s: ConsolesApiService) => s.ping(), verb: 'GET', path: '/user/ping', body: null },
  ])('$method sends $verb $path', ({ call, verb, path, body }) => {
    const response = { ok: true };
    const results = recordEmissions(call(service) as Observable<unknown>);

    const req = http.expectOne(`${TEST_API}${path}`);
    expect(req.request.method).toBe(verb);
    expect(req.request.body).toEqual(body);
    req.flush(response);

    expect(results).toEqual([response]);
  });

  describe('heartbeat$', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    /**
     * Verifies: the heartbeat pings the API every 60 s, emitting true for an answer and false for a failed
     * ping, and keeps beating after a failure.
     * Interacts with: HttpTestingController (GET /user/ping), Vitest fake interval timers.
     * Data: three beats: answered, failed with a 503, answered.
     */
    it('pings every minute and maps a failed ping to false', async () => {
      const beats = recordEmissions(service.heartbeat$);

      await vi.advanceTimersByTimeAsync(59999);
      http.expectNone(`${TEST_API}/user/ping`);

      await vi.advanceTimersByTimeAsync(1);
      http.expectOne(`${TEST_API}/user/ping`).flush({});
      await vi.advanceTimersByTimeAsync(60000);
      http.expectOne(`${TEST_API}/user/ping`).flush('down', { status: 503, statusText: 'Service Unavailable' });
      await vi.advanceTimersByTimeAsync(60000);
      http.expectOne(`${TEST_API}/user/ping`).flush({});

      expect(beats).toEqual([true, false, true]);
    });

    /**
     * Verifies: the heartbeat sends nothing until something subscribes to it.
     * Interacts with: HttpTestingController, Vitest fake interval timers.
     * Data: two minutes with no subscriber.
     */
    it('does not ping without a subscriber', async () => {
      await vi.advanceTimersByTimeAsync(120000);

      http.expectNone(`${TEST_API}/user/ping`);
    });
  });
});
