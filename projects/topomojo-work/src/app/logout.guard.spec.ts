// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { logoutGuard } from './auth.guard';

describe('logoutGuard', () => {
  /**
   * Verifies: the guard logs the user out once and redirects to the home route.
   * Interacts with: AuthService.logout (stubbed), the real router's parseUrl.
   * Data: an empty route and router state.
   */
  it('logs out and sends the tab home', () => {
    const auth = { logout: vi.fn() } satisfies Pick<AuthService, 'logout'>;
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });

    const result = TestBed.runInInjectionContext(() =>
      logoutGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));

    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect((result as UrlTree).toString()).toBe('/');
  });
});
