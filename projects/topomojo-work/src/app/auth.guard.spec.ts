// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, provideRouter, RouterStateSnapshot, UrlTree } from '@angular/router';
import { BehaviorSubject, firstValueFrom, Observable } from 'rxjs';
import { AuthGuard } from './auth.guard';
import { AuthService, AuthTokenState } from './auth.service';

describe('AuthGuard', () => {
  function setup(token: AuthTokenState, redirectUrl = '') {
    const auth = {
      tokenState$: new BehaviorSubject<AuthTokenState>(token),
      redirectUrl,
    } satisfies Pick<AuthService, 'tokenState$' | 'redirectUrl'>;
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    return { guard: TestBed.inject(AuthGuard), auth };
  }

  const route = {} as ActivatedRouteSnapshot;
  const at = (url: string) => ({ url }) as RouterStateSnapshot;
  const first = (result: ReturnType<AuthGuard['canActivate']>) => firstValueFrom(result as Observable<boolean | UrlTree>);

  /**
   * Verifies: a valid token passes canActivate and canActivateChild and keeps the saved redirect URL.
   * Interacts with: AuthService.tokenState$ and redirectUrl (stubbed), the real router's parseUrl.
   * Data: a valid token; navigating to /topo/ws1/settings with /mojo/g1 saved.
   */
  it('lets a signed-in user through', async () => {
    const { guard, auth } = setup(AuthTokenState.valid, '/mojo/g1');

    expect(await first(guard.canActivate(route, at('/topo/ws1/settings')))).toBe(true);
    expect(await first(guard.canActivateChild(route, at('/topo/ws1/settings')))).toBe(true);
    expect(auth.redirectUrl).toBe('/mojo/g1');
  });

  /**
   * Verifies: without a valid token a deep link goes to /login and is saved as the redirect URL.
   * Interacts with: AuthService.tokenState$ and redirectUrl (stubbed), the real router's parseUrl.
   * Data: an invalid token; navigating to /topo/ws1/settings, then (child check) /mojo/g1.
   */
  it('sends a signed-out user to login and saves the requested URL', async () => {
    const { guard, auth } = setup(AuthTokenState.invalid);

    const value = await first(guard.canActivate(route, at('/topo/ws1/settings')));
    expect(value).toBeInstanceOf(UrlTree);
    expect(value.toString()).toBe('/login');
    expect(auth.redirectUrl).toBe('/topo/ws1/settings');

    expect((await first(guard.canActivateChild(route, at('/mojo/g1')))).toString()).toBe('/login');
    expect(auth.redirectUrl).toBe('/mojo/g1');
  });

  /**
   * Verifies: without a valid token the root URL is sent to the home route, not to login.
   * Interacts with: AuthService.tokenState$ (stubbed), the real router's parseUrl.
   * Data: an invalid token; navigating to /.
   */
  it('sends a signed-out user at the root URL home', async () => {
    const { guard, auth } = setup(AuthTokenState.invalid);

    const value = await first(guard.canActivate(route, at('/')));

    expect(value).toBeInstanceOf(UrlTree);
    expect(value.toString()).toBe('/');
    expect(auth.redirectUrl).toBe('/');
  });

  /**
   * Verifies: every token state except valid is treated as signed out, an expiring token included (current behavior).
   * Interacts with: AuthService.tokenState$ (stubbed), the real router's parseUrl.
   * Data: unknown, expiring and expired tokens; navigating to /topo/ws1/settings.
   */
  it.each([AuthTokenState.unknown, AuthTokenState.expiring, AuthTokenState.expired])(
    'sends a user with a %s token to login (current behavior)',
    async (token) => {
      const { guard } = setup(token);

      const value = await first(guard.canActivate(route, at('/topo/ws1/settings')));

      // Current behavior for expiring; see the defects list.
      expect(value.toString()).toBe('/login');
    },
  );

  /**
   * Verifies: each check reads the token state at the time of the check, so a later sign-in lets the next navigation through.
   * Interacts with: AuthService.tokenState$ (stubbed).
   * Data: one check while invalid, one after the token turns valid.
   */
  it('reflects the current token state on each check', async () => {
    const { guard, auth } = setup(AuthTokenState.invalid);
    expect((await first(guard.canActivate(route, at('/about')))).toString()).toBe('/login');

    auth.tokenState$.next(AuthTokenState.valid);

    expect(await first(guard.canActivate(route, at('/about')))).toBe(true);
  });
});
