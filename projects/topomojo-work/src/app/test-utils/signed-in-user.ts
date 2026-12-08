// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { onTestFinished, vi } from 'vitest';
import { BehaviorSubject, of } from 'rxjs';
import type { User } from 'oidc-client-ts';
import { ApiUser } from '../api/gen/models';
import { ProfileService } from '../api/profile.service';
import { AuthService, AuthTokenState } from '../auth.service';
import { UserService } from '../user.service';
import { ApiStub } from './api-stub';
import { AnyProvider } from './unstubbed';

/** The AuthService members UserService and the guards read. */
export type AuthStub = Pick<AuthService, 'tokenState$' | 'oidcUser' | 'auth_header' | 'redirectUrl' | 'expireToken'>;

/** An ApiUser with no roles; spread it and set the flag a test needs. */
export function apiUser(overrides: Partial<ApiUser> = {}): ApiUser {
  return {
    id: 'user-1',
    name: 'Test User',
    scope: '',
    workspaceLimit: 1,
    gamespaceLimit: 1,
    gamespaceMaxMinutes: 60,
    gamespaceCleanupGraceMinutes: 0,
    appRole: 'user',
    role: 'user',
    isAdmin: false,
    isObserver: false,
    isCreator: false,
    isBuilder: false,
    whenCreated: '2026-01-01T00:00:00Z',
    apiKeys: [],
    ...overrides,
  };
}

/**
 * Provides the real UserService, which is how the app learns who the user is:
 * once AuthService reports a valid token, UserService calls
 * ProfileService.register and publishes the result on `user$`. AuthService and
 * ProfileService are stubbed at that boundary.
 *
 * UserService starts `timer(1000, 1800000)` in its constructor, so this
 * installs fake interval timers for the rest of the test (restored when it
 * finishes; Vitest runs with `isolate: false`, so a real interval would keep
 * firing into later tests). Call `signIn()` after the component or guard is
 * built to fire the first registration; `user$` then holds `user`.
 *
 * Pass `user: null` for a valid token whose registration fails (the app then
 * treats the user as signed out).
 */
export function signedInUserProviders(user: ApiUser | null) {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });

  const tokenState$ = new BehaviorSubject<AuthTokenState>(AuthTokenState.valid);
  const auth: AuthStub = {
    tokenState$,
    oidcUser: { profile: { sub: user?.id ?? 'nobody', name: user?.name ?? '' } } as unknown as User,
    auth_header: () => 'Bearer test-token',
    redirectUrl: '',
    expireToken: () => {},
  };
  const profileApi = {
    register: vi.fn(() => of(user as ApiUser)),
    logout: vi.fn(() => of(null)),
  } satisfies ApiStub<ProfileService>;

  const providers: AnyProvider[] = [
    UserService,
    { provide: AuthService, useValue: auth },
    { provide: ProfileService, useValue: profileApi },
  ];

  /** Fires UserService's first registration, so `user$` holds the user. */
  const signIn = () => {
    vi.advanceTimersByTime(1000);
  };

  return { providers, auth, tokenState$, profileApi, signIn };
}
