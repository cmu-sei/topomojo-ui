// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { ProfileService } from './profile.service';

interface Endpoint {
  name: string;
  call: (api: ProfileService) => Observable<unknown>;
  method: string;
  url: string;
  body: unknown;
}

const RESPONSE = { id: 'response-1' };

describe('ProfileService', () => {
  let api: ProfileService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([ProfileService]) });
    api = TestBed.inject(ProfileService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: each endpoint sends its method, its URL under ApiSettings.api (list with the search as its query
   * string) and its body, and passes the response through.
   * Interacts with: the real ProfileService and GeneratedProfileService over HttpTestingController, the
   * ApiSettings stub (TEST_API).
   * Data: a user search for service accounts in scope 'ops', user u-1, a changed profile.
   */
  it.each<Endpoint>([
    {
      name: 'list',
      call: (a) => a.list({ term: 'pat', scope: 'ops', isServiceAccount: true, take: 25 }),
      method: 'GET',
      url: `${TEST_API}/users?term=pat&scope=ops&isServiceAccount=true&take=25`,
      body: null,
    },
    { name: 'listScopes', call: (a) => a.listScopes(), method: 'GET', url: `${TEST_API}/user/scopes`, body: null },
    { name: 'load', call: (a) => a.load(), method: 'GET', url: `${TEST_API}/user`, body: null },
    { name: 'update', call: (a) => a.update({ id: 'u-1', role: 'builder' }), method: 'POST', url: `${TEST_API}/user`, body: { id: 'u-1', role: 'builder' } },
    { name: 'delete', call: (a) => a.delete('u-1'), method: 'DELETE', url: `${TEST_API}/user/u-1`, body: null },
    { name: 'ticket', call: (a) => a.ticket(), method: 'GET', url: `${TEST_API}/user/ticket`, body: null },
    { name: 'login', call: (a) => a.login(), method: 'POST', url: `${TEST_API}/user/login`, body: null },
    { name: 'logout', call: (a) => a.logout(), method: 'POST', url: `${TEST_API}/user/logout`, body: null },
    { name: 'getApiKeys', call: (a) => a.getApiKeys('u-1'), method: 'GET', url: `${TEST_API}/user/u-1/keys`, body: null },
    { name: 'generateApiKey', call: (a) => a.generateApiKey('u-1'), method: 'POST', url: `${TEST_API}/apikey/u-1`, body: null },
    { name: 'deleteApiKey', call: (a) => a.deleteApiKey('k-1'), method: 'DELETE', url: `${TEST_API}/apikey/k-1`, body: null },
  ])('$name sends $method $url', ({ call, method, url, body }) => {
    const responses = recordEmissions(call(api));

    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(body);
    req.flush(RESPONSE);

    expect(responses).toEqual([RESPONSE]);
  });

  /**
   * Verifies: register posts the OIDC profile with the given Authorization header, since it runs as an app
   * initializer before the auth interceptor can add one.
   * Interacts with: HttpTestingController.
   * Data: profile sub u-1, header 'Bearer abc'.
   */
  it('registers with the given Authorization header', () => {
    const users = recordEmissions(api.register({ sub: 'u-1', name: 'Pat' }, 'Bearer abc'));

    const req = http.expectOne(`${TEST_API}/user/register`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ sub: 'u-1', name: 'Pat' });
    expect(req.request.headers.get('Authorization')).toBe('Bearer abc');
    req.flush({ id: 'u-1', name: 'Pat' });

    expect(users).toEqual([{ id: 'u-1', name: 'Pat' }]);
  });
});
