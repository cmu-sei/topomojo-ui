// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { DispatchService } from './dispatch.service';

interface Endpoint {
  name: string;
  call: (api: DispatchService) => Observable<unknown>;
  method: string;
  url: string;
  body: unknown;
}

const RESPONSE = { id: 'response-1' };
const NEW_DISPATCH = { referenceId: 'ref-1', trigger: 'ls -la', targetGroup: 'gs-1', targetName: 'kali' };
const CHANGED_DISPATCH = { id: 'd-1', result: 'total 0', error: '' };

describe('DispatchService', () => {
  let api: DispatchService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([DispatchService]) });
    api = TestBed.inject(DispatchService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: each endpoint sends its method, its URL under ApiSettings.api (list with the search as its query
   * string, empty values left out) and its body, and passes the response through.
   * Interacts with: the real DispatchService and GeneratedDispatchService over HttpTestingController, the
   * ApiSettings stub (TEST_API).
   * Data: a dispatch search for gamespace gs-1, dispatch d-1.
   */
  it.each<Endpoint>([
    {
      name: 'list',
      call: (a) => a.list({ term: '', gs: 'gs-1', since: '2026-06-01T12:00:00Z' }),
      method: 'GET',
      url: `${TEST_API}/dispatches?gs=gs-1&since=2026-06-01T12%3A00%3A00Z`,
      body: null,
    },
    { name: 'load', call: (a) => a.load('d-1'), method: 'GET', url: `${TEST_API}/dispatch/d-1`, body: null },
    { name: 'create', call: (a) => a.create(NEW_DISPATCH), method: 'POST', url: `${TEST_API}/dispatch`, body: NEW_DISPATCH },
    { name: 'update', call: (a) => a.update(CHANGED_DISPATCH), method: 'PUT', url: `${TEST_API}/dispatch`, body: CHANGED_DISPATCH },
    { name: 'delete', call: (a) => a.delete('d-1'), method: 'DELETE', url: `${TEST_API}/dispatch/d-1`, body: null },
  ])('$name sends $method $url', ({ call, method, url, body }) => {
    const responses = recordEmissions(call(api));

    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(body);
    req.flush(RESPONSE);

    expect(responses).toEqual([RESPONSE]);
  });
});
