// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
   * Verifies: each method sends its request to its endpoint with its HTTP method and body, and returns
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
    { method: 'nets', call: (s: ConsolesApiService) => s.nets('vm-1'), verb: 'GET', path: '/vm/vm-1/nets', body: null },
  ])('$method sends $verb $path', ({ call, verb, path, body }) => {
    const response = { ok: true };
    const results = recordEmissions(call(service) as Observable<unknown>);

    const req = http.expectOne(`${TEST_API}${path}`);
    expect(req.request.method).toBe(verb);
    expect(req.request.body).toEqual(body);
    req.flush(response);

    expect(results).toEqual([response]);
  });
});
