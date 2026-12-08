// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, provideRouter, RouterStateSnapshot, UrlTree } from '@angular/router';
import { firstValueFrom, Observable } from 'rxjs';
import { ObserverGuard } from './observer.guard';
import { apiUser, signedInUserProviders } from './test-utils/signed-in-user';
import { ApiUser } from './api/gen/models';

describe('ObserverGuard', () => {
  function setup(user: ApiUser | null) {
    const session = signedInUserProviders(user);
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...session.providers] });
    const guard = TestBed.inject(ObserverGuard);
    session.signIn();
    return guard;
  }

  const route = {} as ActivatedRouteSnapshot;
  const state = { url: '/observe' } as RouterStateSnapshot;

  async function results(guard: ObserverGuard): Promise<Array<boolean | UrlTree>> {
    const values: Array<boolean | UrlTree> = [];
    for (const result of [guard.canActivate(route, state), guard.canActivateChild(route, state), guard.canLoad({}, [])]) {
      values.push(await firstValueFrom(result as Observable<boolean | UrlTree>));
    }
    return values;
  }

  /**
   * Verifies: an observer passes canActivate, canActivateChild and canLoad.
   * Interacts with: real UserService over stubbed AuthService and ProfileService.register.
   * Data: a registered user with the observer role (isObserver only).
   */
  it('lets an observer through', async () => {
    const guard = setup(apiUser({ role: 'observer', isObserver: true }));

    expect(await results(guard)).toEqual([true, true, true]);
  });

  /**
   * Verifies: a creator passes, since the API reports creators as observers too.
   * Interacts with: real UserService over stubbed AuthService and ProfileService.register.
   * Data: a creator as the API sends it (isObserver, isCreator, isBuilder).
   */
  it('lets a creator through', async () => {
    const guard = setup(apiUser({ role: 'creator', isObserver: true, isCreator: true, isBuilder: true }));

    expect(await results(guard)).toEqual([true, true, true]);
  });

  /**
   * Verifies: a builder, the nearest role without observer rights, is sent home by all three checks.
   * Interacts with: real UserService over stubbed AuthService and ProfileService.register.
   * Data: a builder as the API sends it (isBuilder only).
   */
  it('sends a builder home', async () => {
    const guard = setup(apiUser({ role: 'builder', isBuilder: true }));

    const values = await results(guard);
    expect(values.map((v) => v.toString())).toEqual(['/', '/', '/']);
    values.forEach((v) => expect(v).toBeInstanceOf(UrlTree));
  });

  /**
   * Verifies: the guard reads only isObserver, so a user flagged admin without isObserver is sent home.
   * The API sets isObserver for every administrator (UserModels.cs), so this case does not arise with real data.
   * Interacts with: real UserService over stubbed AuthService and ProfileService.register.
   * Data: a registered user with isAdmin and no isObserver.
   */
  it('sends an admin without the observer flag home', async () => {
    const guard = setup(apiUser({ role: 'administrator', isAdmin: true }));

    const value = await firstValueFrom(guard.canActivate(route, state) as Observable<boolean | UrlTree>);
    expect(value).toBeInstanceOf(UrlTree);
    expect(value.toString()).toBe('/');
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
