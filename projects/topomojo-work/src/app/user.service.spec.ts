// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { BehaviorSubject, NEVER, of, Subject, throwError } from 'rxjs';
import type { User } from 'oidc-client-ts';
import { ApiUser } from './api/gen/models';
import { ProfileService } from './api/profile.service';
import { AuthService, AuthTokenState } from './auth.service';
import { ConfigService } from './config.service';
import { UserService } from './user.service';
import { ApiStub } from './test-utils/api-stub';
import { recordEmissions } from './test-utils/record-emissions';
import { apiUser } from './test-utils/signed-in-user';
import { captureUnhandledRxErrors, flush } from './test-utils/unhandled-rx-errors';

describe('UserService', () => {
  const HALF_HOUR = 1_800_000;
  const profile = { sub: 'user-1', name: 'Test User' };

  beforeEach(() => {
    // UserService registers through timer(1000, 1800000); fake the interval it runs on.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(opts: { state?: AuthTokenState; register?: ProfileService['register'] } = {}) {
    const tokenState$ = new BehaviorSubject<AuthTokenState>(opts.state ?? AuthTokenState.valid);
    const auth = {
      tokenState$,
      oidcUser: { profile } as unknown as User,
      auth_header: vi.fn(() => 'Bearer test-token'),
      redirectUrl: '',
      signingOut: false as boolean,
      expireToken: vi.fn(),
    } satisfies Pick<AuthService, 'tokenState$' | 'oidcUser' | 'auth_header' | 'redirectUrl' | 'signingOut' | 'expireToken'>;
    const user = apiUser({ isCreator: true });
    const profileApi = {
      register: vi.fn(opts.register ?? (() => of(user))),
      logout: vi.fn(() => of(null)),
    } satisfies ApiStub<ProfileService>;
    const router = { navigate: vi.fn(() => Promise.resolve(true)) } satisfies Pick<Router, 'navigate'>;
    const config = { currentPath: '/topo/ws1/settings' } satisfies Pick<ConfigService, 'currentPath'>;

    TestBed.configureTestingModule({
      providers: [
        UserService,
        { provide: AuthService, useValue: auth },
        { provide: ProfileService, useValue: profileApi },
        { provide: Router, useValue: router },
        { provide: ConfigService, useValue: config },
      ],
    });
    const service = TestBed.inject(UserService);
    const users = recordEmissions(service.user$);
    const inits = recordEmissions(service.init$);
    return { service, auth, tokenState$, profileApi, router, user, users, inits };
  }

  /**
   * Verifies: nothing registers during the first second, even with a valid token.
   * Interacts with: ProfileService.register (stubbed), fake interval timers.
   * Data: a valid token; 999 ms pass.
   */
  it('waits a second before registering', () => {
    const { profileApi, users, inits } = setup();

    vi.advanceTimersByTime(999);

    expect(profileApi.register).not.toHaveBeenCalled();
    expect(users).toEqual([null]);
    expect(inits).toEqual([false]);
  });

  /**
   * Verifies: with a valid token, the first tick registers the OIDC profile with the auth header and publishes the user.
   * Interacts with: AuthService stub (tokenState$, oidcUser, auth_header), ProfileService.register.
   * Data: a valid token; the API returns a creator.
   */
  it('registers the signed-in user and publishes the profile', () => {
    const { profileApi, auth, user, users, inits } = setup();

    vi.advanceTimersByTime(1000);

    expect(profileApi.register.mock.calls).toEqual([[profile, 'Bearer test-token']]);
    expect(auth.auth_header).toHaveBeenCalledTimes(1);
    expect(users).toEqual([null, user]);
    expect(inits).toEqual([false, true]);
  });

  /**
   * Verifies: register() (the app initializer) resolves only once the first registration has finished.
   * Interacts with: init$, fake interval timers.
   * Data: a valid token; the promise is checked before and after the first tick.
   */
  it('resolves the app initializer after the first registration', async () => {
    const { service } = setup();
    let resolved = false;
    const done = service.register().then(() => (resolved = true));

    await Promise.resolve();
    expect(resolved).toBe(false);

    vi.advanceTimersByTime(1000);
    await done;
    expect(resolved).toBe(true);
  });

  /**
   * Verifies: a failed registration publishes no user but still finishes initialization.
   * Interacts with: ProfileService.register (errors).
   * Data: a valid token; register fails with a 500.
   */
  it('treats a failed registration as signed out', async () => {
    const { service, users, inits } = setup({ register: () => throwError(() => new Error('500')) });

    vi.advanceTimersByTime(1000);
    await service.register();

    expect(users).toEqual([null, null]);
    expect(inits).toEqual([false, true]);
  });

  /**
   * Verifies: the registration repeats every half hour while the token stays valid, publishing each result.
   * Interacts with: ProfileService.register, fake interval timers.
   * Data: a valid token; the second registration returns an admin.
   */
  it('registers again every half hour', () => {
    const { profileApi, user, users } = setup();
    const admin = apiUser({ isAdmin: true });

    vi.advanceTimersByTime(1000);
    profileApi.register.mockReturnValue(of(admin));
    vi.advanceTimersByTime(HALF_HOUR);

    expect(profileApi.register).toHaveBeenCalledTimes(2);
    expect(users).toEqual([null, user, admin]);
  });

  /**
   * Verifies: a token that becomes valid after the first tick registers at once, without waiting for the next half hour.
   * Interacts with: AuthService.tokenState$, ProfileService.register.
   * Data: an unknown token for the first tick, then valid.
   */
  it('registers as soon as the token becomes valid', () => {
    const { tokenState$, profileApi, user, users } = setup({ state: AuthTokenState.unknown });

    vi.advanceTimersByTime(1000);
    expect(profileApi.register).not.toHaveBeenCalled();

    tokenState$.next(AuthTokenState.valid);

    expect(profileApi.register).toHaveBeenCalledTimes(1);
    expect(users).toEqual([null, user]);
  });

  /**
   * Verifies: an expiring token neither registers nor clears the user.
   * Interacts with: AuthService.tokenState$, ProfileService.register.
   * Data: a registered user, then an expiring token.
   */
  it('keeps the user while the token is expiring', () => {
    const { tokenState$, profileApi, user, users } = setup();
    vi.advanceTimersByTime(1000);

    tokenState$.next(AuthTokenState.expiring);

    expect(profileApi.register).toHaveBeenCalledTimes(1);
    expect(users).toEqual([null, user]);
  });

  /**
   * Verifies: an invalid token finishes initialization at once with no user and no registration.
   * Interacts with: AuthService.tokenState$, ProfileService.register.
   * Data: an invalid token at startup.
   */
  it('finishes initialization signed out when the token is invalid', async () => {
    const { service, profileApi, users, inits } = setup({ state: AuthTokenState.invalid });

    await service.register();
    vi.advanceTimersByTime(1000);

    expect(profileApi.register).not.toHaveBeenCalled();
    // The invalid state arrives while the service is built, so the recordings start from the result.
    expect(users).toEqual([null]);
    expect(inits).toEqual([true]);
  });

  /**
   * Verifies: a token that turns invalid after sign-in clears the user.
   * Interacts with: AuthService.tokenState$.
   * Data: a registered user, then an invalid token.
   */
  it('clears the user when the token turns invalid', () => {
    const { tokenState$, user, users } = setup();
    vi.advanceTimersByTime(1000);

    tokenState$.next(AuthTokenState.invalid);

    expect(users).toEqual([null, user, null]);
  });

  /**
   * Verifies: an expired token saves the current path for after login, logs out at the API, expires the token,
   * clears the user and goes home.
   * Interacts with: AuthService stub (redirectUrl, expireToken), ProfileService.logout, ConfigService.currentPath, Router.navigate.
   * Data: a registered user on /topo/ws1/settings, then an expired token.
   */
  it('signs the user out and goes home when the token expires', () => {
    const { tokenState$, auth, profileApi, router, user, users } = setup();
    vi.advanceTimersByTime(1000);

    tokenState$.next(AuthTokenState.expired);

    expect(auth.redirectUrl).toBe('/topo/ws1/settings');
    expect(profileApi.logout).toHaveBeenCalledTimes(1);
    expect(auth.expireToken).toHaveBeenCalledTimes(1);
    expect(users).toEqual([null, user, null]);
    expect(router.navigate.mock.calls).toEqual([[['/']]]);
  });

  /**
   * Verifies: the sign-out waits for the API logout to answer before clearing the user and going home.
   * Interacts with: ProfileService.logout (pending, then answers), Router.navigate.
   * Data: a registered user, then an expired token while logout is pending.
   */
  it('waits for the API logout before going home', () => {
    const { tokenState$, auth, profileApi, router, user, users } = setup();
    const logout$ = new Subject<null>();
    profileApi.logout.mockReturnValue(logout$);
    vi.advanceTimersByTime(1000);

    tokenState$.next(AuthTokenState.expired);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(users).toEqual([null, user]);

    logout$.next(null);
    expect(auth.expireToken).toHaveBeenCalledTimes(1);
    expect(router.navigate.mock.calls).toEqual([[['/']]]);
  });

  /**
   * Verifies: a logout request that never answers delays the sign-out by at most 5 s, and the timeout is logged.
   * Interacts with: ProfileService.logout (never answers), AuthService.expireToken, Router.navigate, console.error.
   * Data: a registered user, then an expired token; 4.9 s, then 5 s pass.
   */
  it('signs out locally after 5 s when the logout request does not answer', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { tokenState$, auth, profileApi, router, users } = setup();
    profileApi.logout.mockReturnValue(NEVER);
    vi.advanceTimersByTime(1000);

    tokenState$.next(AuthTokenState.expired);
    vi.advanceTimersByTime(4900);
    expect(router.navigate).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(auth.expireToken).toHaveBeenCalledTimes(1);
    expect(router.navigate.mock.calls).toEqual([[['/']]]);
    expect(users.at(-1)).toBeNull();
    expect(logged).toHaveBeenCalledExactlyOnceWith('Logout request failed', expect.objectContaining({ name: 'TimeoutError' }));
  });

  /**
   * Verifies: a token renewed while the logout request is pending keeps the user signed in: no sign-out happens when
   * the 5 s wait runs out.
   * Interacts with: ProfileService.logout (never answers), AuthService.tokenState$, expireToken, Router.navigate.
   * Data: a registered user, an expired token, then a valid one 2 s later; 10 s pass.
   */
  it('keeps the user signed in when the token is renewed during the logout wait', () => {
    const { tokenState$, auth, profileApi, router, user, users } = setup();
    profileApi.logout.mockReturnValue(NEVER);
    vi.advanceTimersByTime(1000);

    tokenState$.next(AuthTokenState.expired);
    vi.advanceTimersByTime(2000);
    tokenState$.next(AuthTokenState.valid);
    vi.advanceTimersByTime(10000);

    expect(auth.expireToken).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(users.at(-1)).toEqual(user);
  });

  /**
   * Verifies: after an in-app Logout, a token renewed during the logout wait doesn't cancel the sign-out: the token is
   * expired, the user cleared and the app goes home once the wait runs out, and the Logout flag is cleared.
   * Interacts with: ProfileService.logout (never answers), AuthService (signingOut, tokenState$, expireToken),
   * Router.navigate, console.error.
   * Data: a registered user, Logout (signingOut set, then an expired token), a valid token 2 s later; 5 s pass.
   */
  it('signs the user out after Logout even when the token is renewed during the logout wait', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { tokenState$, auth, profileApi, router, users } = setup();
    profileApi.logout.mockReturnValue(NEVER);
    vi.advanceTimersByTime(1000);

    auth.signingOut = true;
    tokenState$.next(AuthTokenState.expired);
    vi.advanceTimersByTime(2000);
    tokenState$.next(AuthTokenState.valid);
    vi.advanceTimersByTime(3000);

    expect(auth.expireToken).toHaveBeenCalledTimes(1);
    expect(router.navigate.mock.calls).toEqual([[['/']]]);
    expect(users.at(-1)).toBeNull();
    expect(auth.signingOut).toBe(false);
  });

  /**
   * Verifies: a failed API logout on expiry still expires the token, clears the user and goes home, with no
   * error escaping, and the next expiry signs out again.
   * Interacts with: ProfileService.logout (errors once), AuthService.expireToken, Router.navigate,
   * captureUnhandledRxErrors.
   * Data: a registered user, an expired token whose logout fails, then a fresh token and a second expiry.
   */
  it('signs out locally when the logout request fails on expiry', async () => {
    const errors = captureUnhandledRxErrors();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('logout 502');
    const { tokenState$, auth, profileApi, router, users } = setup();
    profileApi.logout.mockReturnValueOnce(throwError(() => failure));
    vi.advanceTimersByTime(1000);

    tokenState$.next(AuthTokenState.expired);
    await flush();

    expect(auth.expireToken).toHaveBeenCalledTimes(1);
    expect(router.navigate.mock.calls).toEqual([[['/']]]);
    expect(users.at(-1)).toBeNull();

    tokenState$.next(AuthTokenState.valid);
    tokenState$.next(AuthTokenState.expired);
    await flush();

    expect(errors).toEqual([]);
    expect(logged).toHaveBeenCalledExactlyOnceWith('Logout request failed', failure);
    expect(profileApi.logout).toHaveBeenCalledTimes(2);
    expect(auth.expireToken).toHaveBeenCalledTimes(2);
    expect(router.navigate.mock.calls).toEqual([[['/']], [['/']]]);
    expect(users.at(-1)).toBeNull();
  });
});
