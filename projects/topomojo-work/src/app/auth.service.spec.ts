// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, MockInstance, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ReplaySubject } from 'rxjs';
import { AccessTokenEvents, Log, User, UserManager } from 'oidc-client-ts';
import { AuthService, AuthTokenState } from './auth.service';
import { AppUserManagerSettings, ConfigService, Settings } from './config.service';
import { recordEmissions } from './test-utils/record-emissions';
import { captureUnhandledRejections, flush } from './test-utils/unhandled-rx-errors';

const baseOidc: AppUserManagerSettings = {
  authority: 'https://idp.spec/realms/x',
  client_id: 'topomojo-ui',
  redirect_uri: 'http://localhost/oidc',
  automaticSilentRenew: false,
};

/** The UserManager events AuthService subscribes to. */
type ManagerEvent =
  | 'userLoaded'
  | 'userUnloaded'
  | 'accessTokenExpiring'
  | 'accessTokenExpired'
  | 'userSessionChanged'
  | 'silentRenewError';

/**
 * Stubs oidc-client-ts at the UserManager AuthService builds: the real constructor runs (so the settings
 * AuthService passes are visible on `mgr.settings`), the network-facing methods are `vi.fn`s, and the event
 * registrations are recorded so a test can raise an event the way the library would (every handler, in
 * registration order). `restoreMocks` removes the spies after each test.
 */
function fakeUserManager(initialUser: User | null = null) {
  const handlers: Record<ManagerEvent, Array<(...args: unknown[]) => unknown>> = {
    userLoaded: [],
    userUnloaded: [],
    accessTokenExpiring: [],
    accessTokenExpired: [],
    userSessionChanged: [],
    silentRenewError: [],
  };
  const record = (event: ManagerEvent) => (cb: (...args: never[]) => unknown) => {
    handlers[event].push(cb as (...args: unknown[]) => unknown);
    return () => {};
  };
  // UserManagerEvents is not a runtime export of oidc-client-ts; reach its prototype through an instance.
  const events: UserManager['events'] = Object.getPrototypeOf(new UserManager(baseOidc).events);
  vi.spyOn(events, 'addUserLoaded').mockImplementation(record('userLoaded'));
  vi.spyOn(events, 'addUserUnloaded').mockImplementation(record('userUnloaded'));
  vi.spyOn(events, 'addUserSessionChanged').mockImplementation(record('userSessionChanged'));
  vi.spyOn(events, 'addSilentRenewError').mockImplementation(record('silentRenewError'));
  vi.spyOn(AccessTokenEvents.prototype, 'addAccessTokenExpiring').mockImplementation(record('accessTokenExpiring'));
  vi.spyOn(AccessTokenEvents.prototype, 'addAccessTokenExpired').mockImplementation(record('accessTokenExpired'));

  const proto = UserManager.prototype;
  const mgr = {
    getUser: vi.spyOn(proto, 'getUser').mockImplementation(() => Promise.resolve(initialUser)),
    signinRedirect: vi.spyOn(proto, 'signinRedirect').mockImplementation(() => Promise.resolve()),
    signinRedirectCallback: vi.spyOn(proto, 'signinRedirectCallback'),
    signoutRedirect: vi.spyOn(proto, 'signoutRedirect').mockImplementation(() => Promise.resolve()),
    signinSilent: vi.spyOn(proto, 'signinSilent').mockImplementation(() => Promise.resolve(initialUser)),
    signinSilentCallback: vi.spyOn(proto, 'signinSilentCallback').mockImplementation(() => Promise.resolve()),
    clearStaleState: vi.spyOn(proto, 'clearStaleState').mockImplementation(() => Promise.resolve()),
    removeUser: vi.spyOn(proto, 'removeUser').mockImplementation(() => Promise.resolve()),
  };

  const raise = (event: ManagerEvent, ...args: unknown[]) => handlers[event].forEach((cb) => cb(...args));
  return { mgr, handlers, raise };
}

function oidcUser(overrides: Partial<ConstructorParameters<typeof User>[0]> = {}): User {
  return new User({
    access_token: 'access-abc',
    token_type: 'Bearer',
    profile: { sub: 'user-1', iss: 'https://idp.spec/realms/x', aud: 'topomojo', exp: 0, iat: 0, name: 'Test User' },
    ...overrides,
  });
}


describe('AuthService', () => {
  let settings$: ReplaySubject<Settings>;
  let log: MockInstance<typeof console.log>;

  beforeEach(() => {
    // AuthService logs the authority on every settings emission, and some failures with console.log.
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
    settings$ = new ReplaySubject<Settings>(1);
    const config = { settings$ } satisfies Pick<ConfigService, 'settings$'>;
    TestBed.configureTestingModule({
      providers: [{ provide: ConfigService, useValue: config }],
    });
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  /** Builds the service and emits settings with the given oidc block, then lets getUser() settle. */
  async function setup(oidc: Partial<AppUserManagerSettings> = {}, user: User | null = oidcUser()) {
    const fake = fakeUserManager(user);
    const auth = TestBed.inject(AuthService);
    const states = recordEmissions(auth.tokenState$);
    settings$.next({ oidc: { ...baseOidc, ...oidc } });
    await flush();
    return { auth, states, ...fake };
  }

  describe('startup', () => {
    /**
     * Verifies: settings without an oidc authority build no UserManager and leave the token state unknown.
     * Interacts with: ConfigService.settings$ (stubbed), UserManager.getUser (spied).
     * Data: an oidc block with no authority.
     */
    it('waits for settings with an authority before building the user manager', async () => {
      const { mgr } = fakeUserManager();
      const auth = TestBed.inject(AuthService);
      const states = recordEmissions(auth.tokenState$);

      settings$.next({ oidc: { client_id: 'topomojo-ui', redirect_uri: 'http://localhost/oidc' } as AppUserManagerSettings });
      await flush();

      expect(mgr.getUser).not.toHaveBeenCalled();
      expect(auth.mgr).toBeUndefined();
      expect(states).toEqual([AuthTokenState.unknown]);
      expect(log.mock.calls).toEqual([[undefined]]);
    });

    /**
     * Verifies: settings with an authority build a UserManager from the oidc block and name the identity provider by its host.
     * Interacts with: the real UserManager constructor (settings), UserManager.getUser (spied).
     * Data: authority https://idp.spec/realms/x, client topomojo-ui.
     */
    it('builds the user manager from the oidc settings', async () => {
      const { auth, mgr } = await setup();

      expect(auth.mgr).toBeInstanceOf(UserManager);
      expect(auth.mgr.settings.authority).toBe('https://idp.spec/realms/x');
      expect(auth.mgr.settings.client_id).toBe('topomojo-ui');
      expect(auth.mgr.settings.redirect_uri).toBe('http://localhost/oidc');
      expect(auth.authority).toBe('idp.spec');
      expect(mgr.getUser).toHaveBeenCalledTimes(1);
      expect(log.mock.calls).toEqual([['https://idp.spec/realms/x']]);
    });

    /**
     * Verifies: a stored user found at startup makes the token valid.
     * Interacts with: UserManager.getUser (resolves a user).
     * Data: a Bearer user with access token access-abc.
     */
    it('reports a valid token when a user is already signed in', async () => {
      const user = oidcUser();
      const { auth, states } = await setup({}, user);

      expect(states).toEqual([AuthTokenState.unknown, AuthTokenState.valid]);
      expect(auth.oidcUser).toBe(user);
    });

    /**
     * Verifies: no stored user at startup makes the token invalid.
     * Interacts with: UserManager.getUser (resolves null).
     * Data: no user.
     */
    it('reports an invalid token when nobody is signed in', async () => {
      const { auth, states } = await setup({}, null);

      expect(states).toEqual([AuthTokenState.unknown, AuthTokenState.invalid]);
      expect(auth.oidcUser).toBeNull();
    });

    /**
     * Verifies: useLocalStorage keeps the signed-in user in localStorage instead of the default sessionStorage.
     * Interacts with: the UserManager's userStore (real WebStorageStateStore), localStorage, sessionStorage.
     * Data: useLocalStorage true, then false; one value written through the store.
     */
    it.each([
      { useLocalStorage: true, kept: localStorage, notKept: sessionStorage },
      { useLocalStorage: false, kept: sessionStorage, notKept: localStorage },
    ])('stores the user in the chosen web storage (useLocalStorage: $useLocalStorage)', async ({ useLocalStorage, kept, notKept }) => {
      const { auth } = await setup({ useLocalStorage });

      await auth.mgr.settings.userStore.set('user:spec', 'stored');

      expect(kept.getItem('oidc.user:spec')).toBe('stored');
      expect(notKept.getItem('oidc.user:spec')).toBeNull();
    });

    /**
     * Verifies: debug turns on oidc-client-ts DEBUG logging to the console; without it the log level is untouched.
     * Interacts with: oidc-client-ts Log.setLevel and Log.setLogger (spied).
     * Data: debug true, then a second service with debug false.
     */
    it('turns on oidc-client-ts debug logging only when debug is set', async () => {
      const setLevel = vi.spyOn(Log, 'setLevel').mockImplementation(() => {});
      const setLogger = vi.spyOn(Log, 'setLogger').mockImplementation(() => {});

      await setup({ debug: true });

      expect(setLevel.mock.calls).toEqual([[Log.DEBUG]]);
      expect(setLogger.mock.calls).toEqual([[console]]);

      settings$.next({ oidc: { ...baseOidc, debug: false } });
      await flush();
      expect(setLevel).toHaveBeenCalledTimes(1);
    });
  });

  describe('token', () => {
    /**
     * Verifies: isAuthenticated is true for a valid or expiring token and false otherwise.
     * Interacts with: tokenState$.
     * Data: each AuthTokenState.
     */
    it.each([
      [AuthTokenState.unknown, false],
      [AuthTokenState.valid, true],
      [AuthTokenState.expiring, true],
      [AuthTokenState.invalid, false],
      [AuthTokenState.expired, false],
    ])('reports isAuthenticated for %s as %s', async (state, expected) => {
      const { auth } = await setup();
      auth.tokenState$.next(state);

      expect(await auth.isAuthenticated()).toBe(expected);
    });

    /**
     * Verifies: access_token and auth_header carry the user's token, or 'no_token' without a user.
     * Interacts with: UserManager.getUser (a user, then none).
     * Data: a Bearer user with access token access-abc; then a service with no user.
     */
    it('builds the token and Authorization header from the signed-in user', async () => {
      const { auth } = await setup();

      expect(auth.access_token()).toBe('access-abc');
      expect(auth.auth_header()).toBe('Bearer access-abc');
    });

    /**
     * Verifies: without a signed-in user both the token and the header are 'no_token'.
     * Interacts with: UserManager.getUser (resolves null).
     * Data: no user.
     */
    it("reports 'no_token' when nobody is signed in", async () => {
      const { auth } = await setup({}, null);

      expect(auth.access_token()).toBe('no_token');
      expect(auth.auth_header()).toBe('no_token');
    });

    /**
     * Verifies: auth_header records the time of the call, which the renew-if-active check reads.
     * Interacts with: Date.now (spied).
     * Data: Date.now at 1,000,000 ms.
     */
    it('marks the user active when the header is read', async () => {
      const { auth } = await setup();
      vi.spyOn(Date, 'now').mockReturnValue(1_000_000);

      auth.auth_header();

      expect(auth.lastCall).toBe(1_000_000);
    });
  });

  describe('events', () => {
    /**
     * Verifies: a user loaded later (sign-in, silent renew) makes the token valid with that user.
     * Interacts with: the UserManager's userLoaded event.
     * Data: no user at startup, then a loaded user.
     */
    it('reports a valid token when a user loads', async () => {
      const { auth, states, raise } = await setup({}, null);
      const user = oidcUser({ access_token: 'renewed' });

      raise('userLoaded', user);

      expect(states).toEqual([AuthTokenState.unknown, AuthTokenState.invalid, AuthTokenState.valid]);
      expect(auth.auth_header()).toBe('Bearer renewed');
    });

    /**
     * Verifies: an unloaded user makes the token invalid and drops the user.
     * Interacts with: the UserManager's userUnloaded event.
     * Data: a signed-in user, then unload.
     */
    it('reports an invalid token when the user unloads', async () => {
      const { auth, states, raise } = await setup();

      raise('userUnloaded');

      expect(states).toEqual([AuthTokenState.unknown, AuthTokenState.valid, AuthTokenState.invalid]);
      expect(auth.oidcUser).toBeNull();
      expect(auth.auth_header()).toBe('no_token');
    });

    /**
     * Verifies: with the library's automatic silent renew on, an expiring token changes nothing in AuthService.
     * Interacts with: the accessTokenExpiring event (the library's own renew handler runs too), UserManager.signinSilent.
     * Data: automaticSilentRenew true.
     */
    it('leaves an expiring token to the automatic silent renew', async () => {
      const { states, raise, mgr } = await setup({ automaticSilentRenew: true });
      const renewsBefore = mgr.signinSilent.mock.calls.length;

      raise('accessTokenExpiring');
      await flush();

      expect(states).toEqual([AuthTokenState.unknown, AuthTokenState.valid]);
      // The library's renew handler, registered before AuthService's, renews once.
      expect(mgr.signinSilent.mock.calls.length).toBe(renewsBefore + 1);
    });

    /**
     * Verifies: without automatic renew or renew-if-active, an expiring token is reported and not renewed.
     * Interacts with: the accessTokenExpiring event, UserManager.signinSilent.
     * Data: automaticSilentRenew false, silentRenewIfActiveSeconds unset.
     */
    it('reports an expiring token without renewing it', async () => {
      const { states, raise, mgr } = await setup();

      raise('accessTokenExpiring');

      expect(states.at(-1)).toBe(AuthTokenState.expiring);
      expect(mgr.signinSilent).not.toHaveBeenCalled();
    });

    /**
     * Verifies: a user active within silentRenewIfActiveSeconds gets a silent renew when the token is expiring.
     * Interacts with: the accessTokenExpiring event, Date.now (spied), UserManager.signinSilent.
     * Data: a 60 s window; the header was read 30 s before the event.
     */
    it('renews silently when the user was active recently', async () => {
      const { auth, states, raise, mgr } = await setup({ silentRenewIfActiveSeconds: 60 });
      const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
      auth.auth_header();
      now.mockReturnValue(1_030_000);

      raise('accessTokenExpiring');

      expect(mgr.signinSilent).toHaveBeenCalledTimes(1);
      expect(states.at(-1)).toBe(AuthTokenState.expiring);
    });

    /**
     * Verifies: a user idle longer than silentRenewIfActiveSeconds gets no silent renew.
     * Interacts with: the accessTokenExpiring event, Date.now (spied), UserManager.signinSilent.
     * Data: a 60 s window; the header was read 90 s before the event.
     */
    it('does not renew when the user has been idle', async () => {
      const { auth, raise, mgr } = await setup({ silentRenewIfActiveSeconds: 60 });
      const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
      auth.auth_header();
      now.mockReturnValue(1_090_000);

      raise('accessTokenExpiring');

      expect(mgr.signinSilent).not.toHaveBeenCalled();
    });

    /**
     * Verifies: a failed silent renew removes the stored user.
     * Interacts with: UserManager.signinSilent (rejects), UserManager.removeUser.
     * Data: silentLogin() with the renew failing.
     */
    it('removes the user when a silent renew fails', async () => {
      const { auth, mgr } = await setup();
      mgr.signinSilent.mockImplementation(() => Promise.reject(new Error('login_required')));

      auth.silentLogin();
      await flush();

      expect(mgr.removeUser).toHaveBeenCalledTimes(1);
    });

    /**
     * Verifies: an expired token is reported and the stored user removed.
     * Interacts with: the accessTokenExpired event, UserManager.removeUser.
     * Data: a signed-in user.
     */
    it('reports an expired token and removes the user', async () => {
      const { states, raise, mgr } = await setup();

      raise('accessTokenExpired');

      expect(states.at(-1)).toBe(AuthTokenState.expired);
      expect(mgr.removeUser).toHaveBeenCalledTimes(1);
    });

    /**
     * Verifies: a silent renew error is logged and the stored user removed.
     * Interacts with: the silentRenewError event, console.log (spied), UserManager.removeUser.
     * Data: a renew error.
     */
    it('removes the user on a silent renew error', async () => {
      const { raise, mgr } = await setup();
      const error = new Error('renew failed');
      log.mockClear();

      raise('silentRenewError', error);

      expect(log.mock.calls).toEqual([[error]]);
      expect(mgr.removeUser).toHaveBeenCalledTimes(1);
    });

    /**
     * Verifies: a session change is only logged; the token state is unchanged.
     * Interacts with: the userSessionChanged event, console.log (spied).
     * Data: a signed-in user.
     */
    it('only logs a session change', async () => {
      const { states, raise } = await setup();
      log.mockClear();

      raise('userSessionChanged');

      expect(log.mock.calls).toEqual([['sessionChanged']]);
      expect(states).toEqual([AuthTokenState.unknown, AuthTokenState.valid]);
    });
  });

  describe('sign in and out', () => {
    /**
     * Verifies: autoLogin redirects to the identity provider once when autoLogin is set, with the redirect URL as state.
     * Interacts with: UserManager.signinRedirect, UserManager.signinRedirectCallback.
     * Data: autoLogin true, redirectUrl /topo/ws1; then a completed login callback.
     */
    it('redirects to sign in automatically until a login completes', async () => {
      const { auth, mgr } = await setup({ autoLogin: true }, null);
      auth.redirectUrl = '/topo/ws1';
      const user = oidcUser();
      mgr.signinRedirectCallback.mockImplementation(() => Promise.resolve(user));

      expect(auth.autoLogin()).toBe(true);
      expect(mgr.signinRedirect.mock.calls).toEqual([[{ state: '/topo/ws1' }]]);

      expect(await auth.externalLoginCallback('http://localhost/oidc?code=c')).toBe(user);
      expect(mgr.signinRedirectCallback.mock.calls).toEqual([['http://localhost/oidc?code=c']]);
      expect(auth.autoLogin()).toBe(false);
      expect(mgr.signinRedirect).toHaveBeenCalledTimes(1);
    });

    /**
     * Verifies: without autoLogin, autoLogin() does nothing.
     * Interacts with: UserManager.signinRedirect.
     * Data: autoLogin unset.
     */
    it('does not redirect automatically when autoLogin is off', async () => {
      const { auth, mgr } = await setup({}, null);

      expect(auth.autoLogin()).toBe(false);
      expect(mgr.signinRedirect).not.toHaveBeenCalled();
    });

    /**
     * Verifies: externalLogin passes the given URL (or the saved redirect URL) as the sign-in state, and logs a failed redirect.
     * Interacts with: UserManager.signinRedirect (resolves, then rejects), console.log (spied).
     * Data: externalLogin('/mojo/g1'), then externalLogin() with redirectUrl /about and the redirect failing.
     */
    it('starts the sign-in redirect with the return URL as state', async () => {
      const { auth, mgr } = await setup({}, null);

      auth.externalLogin('/mojo/g1');
      auth.redirectUrl = '/about';
      const failure = new Error('popup blocked');
      mgr.signinRedirect.mockImplementationOnce(() => Promise.reject(failure));
      log.mockClear();
      auth.externalLogin();
      await flush();

      expect(mgr.signinRedirect.mock.calls).toEqual([[{ state: '/mojo/g1' }], [{ state: '/about' }]]);
      expect(log.mock.calls).toEqual([[failure]]);
    });

    /**
     * Verifies: logout with autoLogout signs out at the identity provider and leaves the token state alone.
     * Interacts with: UserManager.signoutRedirect, UserManager.removeUser.
     * Data: a signed-in user, autoLogout true.
     */
    it('signs out at the identity provider when autoLogout is set', async () => {
      const { auth, states, mgr } = await setup({ autoLogout: true });

      auth.logout();
      await flush();

      expect(mgr.signoutRedirect).toHaveBeenCalledTimes(1);
      expect(mgr.removeUser).not.toHaveBeenCalled();
      expect(states.at(-1)).toBe(AuthTokenState.valid);
    });

    /**
     * Verifies: a failed sign-out redirect calls text() on the error, so an Error rejects unhandled (current behavior).
     * Interacts with: UserManager.signoutRedirect (rejects), captureUnhandledRejections.
     * Data: a signed-in user, autoLogout true, the redirect failing with an Error.
     */
    it('lets a failed sign-out redirect reject unhandled (current behavior)', async () => {
      const { auth, mgr } = await setup({ autoLogout: true });
      mgr.signoutRedirect.mockImplementation(() => Promise.reject(new Error('network down')));
      const rejections = captureUnhandledRejections();

      auth.logout();
      await flush();

      // Current behavior; see the defects list.
      expect(rejections).toHaveLength(1);
      expect(rejections[0]).toBeInstanceOf(TypeError);
      expect(String(rejections[0])).toMatch(/err\.text is not a function/);
    });

    /**
     * Verifies: logout without autoLogout ends the session locally: the token is expired and the user removed.
     * Interacts with: UserManager.removeUser, UserManager.signoutRedirect.
     * Data: a signed-in user, autoLogout unset.
     */
    it('expires the token locally when autoLogout is off', async () => {
      const { auth, states, mgr } = await setup();

      auth.logout();

      expect(states.at(-1)).toBe(AuthTokenState.expired);
      expect(mgr.removeUser).toHaveBeenCalledTimes(1);
      expect(mgr.signoutRedirect).not.toHaveBeenCalled();
    });

    /**
     * Verifies: logout without a signed-in user does nothing.
     * Interacts with: UserManager.removeUser, UserManager.signoutRedirect.
     * Data: no user, autoLogout true.
     */
    it('does nothing on logout when nobody is signed in', async () => {
      const { auth, states, mgr } = await setup({ autoLogout: true }, null);

      auth.logout();

      expect(states.at(-1)).toBe(AuthTokenState.invalid);
      expect(mgr.removeUser).not.toHaveBeenCalled();
      expect(mgr.signoutRedirect).not.toHaveBeenCalled();
    });

    /**
     * Verifies: silentLogin, silentLoginCallback, clearStaleState and expireToken reach the matching UserManager calls.
     * Interacts with: UserManager.signinSilent, signinSilentCallback (rejects once), clearStaleState, removeUser, console.log.
     * Data: one call each; the silent callback failure is logged.
     */
    it('passes silent sign-in, stale-state cleanup and expiry to the user manager', async () => {
      const { auth, mgr } = await setup();
      const failure = new Error('no iframe');
      mgr.signinSilentCallback.mockImplementationOnce(() => Promise.reject(failure));
      log.mockClear();

      auth.silentLogin();
      auth.silentLoginCallback();
      auth.clearStaleState();
      auth.expireToken();
      await flush();

      expect(mgr.signinSilent).toHaveBeenCalledTimes(1);
      expect(mgr.signinSilentCallback).toHaveBeenCalledTimes(1);
      expect(mgr.clearStaleState).toHaveBeenCalledTimes(1);
      expect(mgr.removeUser).toHaveBeenCalledTimes(1);
      expect(log.mock.calls).toEqual([[failure]]);
    });
  });
});
