// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { screen } from '@testing-library/angular';
import type { User } from 'oidc-client-ts';
import { AuthService } from '../auth.service';
import { renderComponent } from '../test-utils/render-component';
import { flush } from '../test-utils/unhandled-rx-errors';
import { OidcComponent } from './oidc.component';

describe('OidcComponent', () => {
  function authStub(callback: () => Promise<User>) {
    return { externalLoginCallback: vi.fn(callback) } satisfies Pick<AuthService, 'externalLoginCallback'>;
  }

  async function renderOidc(callback: () => Promise<User>) {
    const auth = authStub(callback);
    const result = await renderComponent(OidcComponent, {
      providers: [{ provide: AuthService, useValue: auth }],
      configureTestBed: () => {
        vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      },
    });
    const navigateByUrl = vi.mocked(TestBed.inject(Router).navigateByUrl);
    return { ...result, auth, navigateByUrl };
  }

  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only), AuthService (stubbed: the constructor calls it).
   * Data: a login callback that never settles.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(OidcComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [{ provide: AuthService, useValue: authStub(() => new Promise<User>(() => {})) }],
    });

    expect(fixture.componentInstance).toBeInstanceOf(OidcComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: while the callback is processed the page says it is validating the token.
   * Interacts with: AuthService.externalLoginCallback (pending).
   * Data: a login callback that never settles.
   */
  it('shows that the token is being validated', async () => {
    const { auth } = await renderOidc(() => new Promise<User>(() => {}));

    expect(screen.getByText('Validating authentication token...')).toBeInTheDocument();
    expect(auth.externalLoginCallback).toHaveBeenCalledTimes(1);
    expect(auth.externalLoginCallback.mock.calls[0]).toEqual([]);
  });

  /**
   * Verifies: a completed login goes to the URL saved in the sign-in state.
   * Interacts with: AuthService.externalLoginCallback (resolves), Router.navigateByUrl (spied).
   * Data: a user whose state is /topo/ws1/settings.
   */
  it('returns to the saved URL after a completed login', async () => {
    const { navigateByUrl } = await renderOidc(() => Promise.resolve({ state: '/topo/ws1/settings' } as User));
    await flush();

    expect(navigateByUrl.mock.calls).toEqual([['/topo/ws1/settings']]);
  });

  /**
   * Verifies: a completed login with no saved state navigates to the string "undefined" (current behavior).
   * Interacts with: AuthService.externalLoginCallback (resolves), Router.navigateByUrl (spied).
   * Data: a user with no state.
   */
  it('navigates to "undefined" when the login carries no saved URL (current behavior)', async () => {
    const { navigateByUrl } = await renderOidc(() => Promise.resolve({} as User));
    await flush();

    // Current behavior; see the defects list.
    expect(navigateByUrl.mock.calls).toEqual([['undefined']]);
  });

  /**
   * Verifies: a failed login callback shows the error message and stays on the page.
   * Interacts with: AuthService.externalLoginCallback (rejects), Router.navigateByUrl (spied), console.log (spied).
   * Data: the callback fails with "No matching state found in storage".
   */
  it('shows the error when the login callback fails', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const failure = new Error('No matching state found in storage');
    const { fixture, navigateByUrl } = await renderOidc(() => Promise.reject(failure));
    await flush();
    fixture.detectChanges();

    expect(screen.getByText('No matching state found in storage')).toHaveClass('text-danger');
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(log.mock.calls).toEqual([[failure]]);
  });

  /**
   * Verifies: an error response wrapped in an `error` property shows the inner message.
   * Interacts with: AuthService.externalLoginCallback (rejects), console.log (spied).
   * Data: the callback fails with { error: { message: 'access_denied' } }.
   */
  it('shows the inner message of a wrapped error', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { fixture } = await renderOidc(() => Promise.reject({ error: { message: 'access_denied' } }));
    await flush();
    fixture.detectChanges();

    expect(screen.getByText('access_denied')).toBeInTheDocument();
  });
});
