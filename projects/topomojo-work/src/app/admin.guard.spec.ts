// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, provideRouter, RouterStateSnapshot, UrlTree } from '@angular/router';
import { firstValueFrom, Observable } from 'rxjs';
import { AdminGuard } from './admin.guard';
import { apiUser, signedInUserProviders } from './test-utils/signed-in-user';
import { ApiUser } from './api/gen/models';

describe('AdminGuard', () => {
  function setup(user: ApiUser | null) {
    const session = signedInUserProviders(user);
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...session.providers] });
    const guard = TestBed.inject(AdminGuard);
    session.signIn();
    return guard;
  }

  const route = {} as ActivatedRouteSnapshot;
  const state = { url: '/admin' } as RouterStateSnapshot;

  /**
   * Verifies: an admin passes canActivate, canActivateChild and canLoad.
   * Interacts with: real UserService over stubbed AuthService and ProfileService.register.
   * Data: a registered user with isAdmin.
   */
  it('lets an admin through', async () => {
    const guard = setup(apiUser({ isAdmin: true }));

    expect(await firstValueFrom(guard.canActivate(route, state) as Observable<boolean | UrlTree>)).toBe(true);
    expect(await firstValueFrom(guard.canActivateChild(route, state) as Observable<boolean | UrlTree>)).toBe(true);
    expect(await firstValueFrom(guard.canLoad({}, []) as Observable<boolean | UrlTree>)).toBe(true);
  });

  /**
   * Verifies: a user without isAdmin, even an observer, creator and builder, is sent home.
   * Interacts with: real UserService over stubbed AuthService and ProfileService.register.
   * Data: a registered observer/creator/builder without isAdmin.
   */
  it('sends a non-admin observer home', async () => {
    const guard = setup(apiUser({ isObserver: true, isCreator: true, isBuilder: true }));

    for (const result of [
      guard.canActivate(route, state),
      guard.canActivateChild(route, state),
      guard.canLoad({}, []),
    ]) {
      const value = await firstValueFrom(result as Observable<boolean | UrlTree>);
      expect(value).toBeInstanceOf(UrlTree);
      expect(value.toString()).toBe('/');
    }
  });

  /**
   * Verifies: with no registered user (registration failed), the guard sends the user home.
   * Interacts with: real UserService; ProfileService.register returns null.
   * Data: a valid token whose registration returns no user.
   */
  it('sends the user home when no user is registered', async () => {
    const guard = setup(null);

    const value = await firstValueFrom(guard.canActivate(route, state) as Observable<boolean | UrlTree>);
    expect(value.toString()).toBe('/');
  });
});
