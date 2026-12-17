// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('AuthInterceptor', () => {
  let header: string;
  let auth: Pick<AuthService, 'auth_header'>;
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    header = 'Bearer access-abc';
    auth = { auth_header: vi.fn(() => header) };
    // Registered as the app module does: a class interceptor through HTTP_INTERCEPTORS.
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: AuthService, useValue: auth },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  /**
   * Verifies: requests for app assets pass through untouched: no header, no credentials, no token lookup.
   * Interacts with: AuthService.auth_header (stubbed), HttpTestingController.
   * Data: GET assets/settings.json.
   */
  it('passes asset requests through unchanged', () => {
    http.get('assets/settings.json').subscribe();

    const req = backend.expectOne('assets/settings.json');
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(req.request.withCredentials).toBe(false);
    expect(auth.auth_header).not.toHaveBeenCalled();
    req.flush({});
  });

  /**
   * Verifies: without a token, API requests carry credentials (the cookie) and no Authorization header.
   * Interacts with: AuthService.auth_header ('no_token'), HttpTestingController.
   * Data: GET /api/workspaces with nobody signed in.
   */
  it('sends credentials only when there is no token', () => {
    header = 'no_token';

    http.get('/api/workspaces').subscribe();

    const req = backend.expectOne('/api/workspaces');
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(req.request.withCredentials).toBe(true);
    req.flush([]);
  });

  /**
   * Verifies: with a token, API requests carry the Authorization header and credentials.
   * Interacts with: AuthService.auth_header (Bearer token), HttpTestingController.
   * Data: POST /api/workspace with a signed-in user.
   */
  it('adds the Authorization header when signed in', () => {
    http.post('/api/workspace', { name: 'Lab' }).subscribe();

    const req = backend.expectOne('/api/workspace');
    expect(req.request.headers.get('Authorization')).toBe('Bearer access-abc');
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.body).toEqual({ name: 'Lab' });
    expect(auth.auth_header).toHaveBeenCalledTimes(1);
    req.flush({});
  });

  /**
   * Verifies: the asset check matches "assets" anywhere in the URL, so an API path containing it also skips the token.
   * Interacts with: AuthService.auth_header, HttpTestingController.
   * Data: GET /api/assets/report with a signed-in user.
   */
  it('skips the token for any URL containing "assets"', () => {
    http.get('/api/assets/report').subscribe();

    const req = backend.expectOne('/api/assets/report');
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(req.request.withCredentials).toBe(false);
    req.flush({});
  });
});
