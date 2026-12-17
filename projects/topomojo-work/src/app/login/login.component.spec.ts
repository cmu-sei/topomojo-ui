// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { By } from '@angular/platform-browser';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AuthService } from '../auth.service';
import { renderComponent } from '../test-utils/render-component';
import { LoginComponent } from './login.component';

@Component({ selector: 'app-spinner', template: '', standalone: false })
class SpinnerStub {}

describe('LoginComponent', () => {
  function authStub(autoLogin = false) {
    return {
      authority: 'idp.spec',
      autoLogin: vi.fn(() => autoLogin),
      externalLogin: vi.fn(),
    } satisfies Pick<AuthService, 'authority' | 'autoLogin' | 'externalLogin'>;
  }

  async function renderLogin(autoLogin = false) {
    const auth = authStub(autoLogin);
    const result = await renderComponent(LoginComponent, {
      declarations: [SpinnerStub],
      imports: [FontAwesomeModule],
      providers: [{ provide: AuthService, useValue: auth }],
    });
    const spinner = () => result.fixture.debugElement.query(By.directive(SpinnerStub));
    return { ...result, auth, spinner };
  }

  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only), AuthService (stubbed: the constructor reads it).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(LoginComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [{ provide: AuthService, useValue: authStub() }],
    });

    expect(fixture.componentInstance).toBeInstanceOf(LoginComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the page asks the user to log in and names the identity provider on the login button.
   * Interacts with: AuthService.authority and autoLogin (stubbed).
   * Data: authority idp.spec, autoLogin off.
   */
  it('offers a login button naming the identity provider', async () => {
    const { auth, spinner } = await renderLogin();

    expect(screen.getByText('Please login to continue.')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'identity provider' });
    expect(button).toHaveTextContent('Login — idp.spec');
    expect(button).toBeVisible();
    expect(auth.autoLogin).toHaveBeenCalledTimes(1);
    expect(spinner()).toBeNull();
  });

  /**
   * Verifies: clicking Login starts the external login, hides the button and shows the spinner.
   * Interacts with: AuthService.externalLogin (stubbed), the spinner stub.
   * Data: autoLogin off; one click.
   */
  it('starts the login and shows a spinner when the button is clicked', async () => {
    const user = userEvent.setup();
    const { auth, spinner } = await renderLogin();

    await user.click(screen.getByRole('button', { name: 'identity provider' }));

    expect(auth.externalLogin).toHaveBeenCalledTimes(1);
    expect(auth.externalLogin.mock.calls[0]).toEqual([]);
    expect(screen.queryByRole('button', { name: 'identity provider' })).not.toBeInTheDocument();
    expect(spinner()).not.toBeNull();
  });

  /**
   * Verifies: when AuthService starts an automatic login, the button is hidden and the spinner shown at once.
   * Interacts with: AuthService.autoLogin (stubbed: true), AuthService.externalLogin.
   * Data: autoLogin on.
   */
  it('shows the spinner while an automatic login redirects', async () => {
    const { auth, spinner } = await renderLogin(true);

    expect(screen.queryByRole('button', { name: 'identity provider' })).not.toBeInTheDocument();
    expect(spinner()).not.toBeNull();
    expect(auth.externalLogin).not.toHaveBeenCalled();
  });
});
