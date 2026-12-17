// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { HttpClient } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { getDefaultProviders } from './test-utils/default-test-providers';

// The interceptor is registered as AppModule registers it (HTTP_INTERCEPTORS
// with withInterceptorsFromDi), through the launchpoint's default providers.
describe('HttpInterceptorService', () => {
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders() });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  /**
   * Verifies: API requests are sent with credentials, so the browser sends the session cookie that
   * ApiService.login sets.
   * Interacts with: HttpClient, the registered HttpInterceptorService, HttpTestingController.
   * Data: GET and POST requests to the API.
   */
  it.each([
    ['GET', 'http://localhost:5000/api/gamespace/g1'],
    ['POST', 'http://localhost:5000/api/user/login'],
  ])('sends a %s to %s with credentials', (method, url) => {
    http.request(method, url).subscribe();

    const req = backend.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.withCredentials).toBe(true);
    req.flush({});
  });

  /**
   * Verifies: requests for files under assets/ are passed on unchanged, without credentials.
   * Interacts with: HttpClient, the registered HttpInterceptorService, HttpTestingController.
   * Data: the banner's relative settings URL and an absolute assets URL.
   */
  it.each([
    ['../assets/settings.json'],
    ['http://localhost:4201/lp/assets/settings.json'],
  ])('sends %s without credentials', (url) => {
    http.get(url).subscribe();

    const req = backend.expectOne(url);
    expect(req.request.withCredentials).toBe(false);
    req.flush({});
  });
});
