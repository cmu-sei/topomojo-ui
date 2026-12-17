// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, MockInstance, vi } from 'vitest';
import { Component, CUSTOM_ELEMENTS_SCHEMA, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { BehaviorSubject, Subject } from 'rxjs';
import { ApiUser } from '../api/gen/models';
import { ConfigService, Settings } from '../config.service';
import { UserService } from '../user.service';
import { renderComponent } from '../test-utils/render-component';
import { recordEmissions } from '../test-utils/record-emissions';
import { apiUser, signedInUserProviders } from '../test-utils/signed-in-user';
import { HomeComponent } from './home.component';

@Component({ selector: 'app-workspace-creator', template: '', standalone: false })
class WorkspaceCreatorStub {}

@Component({ selector: 'app-login', template: '', standalone: false })
class LoginStub {}

describe('HomeComponent', () => {
  function configStub(lastUrl = '') {
    return {
      settings: { appname: 'Mojo Lab', oidc: {} } as Settings,
      lastUrl,
      sidebar$: new Subject<boolean>(),
    } satisfies Pick<ConfigService, 'settings' | 'lastUrl' | 'sidebar$'>;
  }

  async function renderHome(user: ApiUser | null, lastUrl = '') {
    const session = signedInUserProviders(user);
    const config = configStub(lastUrl);
    let navigateByUrl!: MockInstance<Router['navigateByUrl']>;
    const result = await renderComponent(HomeComponent, {
      declarations: [WorkspaceCreatorStub, LoginStub],
      imports: [FontAwesomeModule],
      providers: [...session.providers, { provide: ConfigService, useValue: config }],
      configureTestBed: () => {
        navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      },
    });
    session.signIn();
    result.fixture.detectChanges();
    const has = (stub: Type<unknown>) => result.fixture.debugElement.query(By.directive(stub)) !== null;
    return { ...result, config, navigateByUrl, has };
  }

  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only), UserService (stubbed: the constructor reads user$).
   * Data: no user.
   */
  it('renders with the default test providers', async () => {
    const userSvc = { user$: new BehaviorSubject<ApiUser | null>(null) } satisfies Pick<UserService, 'user$'>;
    const { fixture } = await renderComponent(HomeComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [{ provide: UserService, useValue: userSvc }],
    });

    expect(fixture.componentInstance).toBeInstanceOf(HomeComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: a signed-in user sees the app name, the getting-started section and the workspace creator, not the login.
   * Interacts with: real UserService (ProfileService.register stubbed), ConfigService (stubbed settings), child stubs.
   * Data: a registered user; appname Mojo Lab.
   */
  it('shows getting started to a signed-in user', async () => {
    const { has } = await renderHome(apiUser());

    expect(screen.getByRole('heading', { level: 1, name: 'Mojo Lab' })).toBeInTheDocument();
    expect(screen.getByText('A simple virtual topology builder and player.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Getting Started' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Find A Space' })).toBeInTheDocument();
    expect(has(WorkspaceCreatorStub)).toBe(true);
    expect(has(LoginStub)).toBe(false);
  });

  /**
   * Verifies: without a registered user the page shows the login, not the getting-started section.
   * Interacts with: real UserService (ProfileService.register returns null), child stubs.
   * Data: a valid token whose registration returns no user.
   */
  it('shows the login when nobody is signed in', async () => {
    const { has } = await renderHome(null);

    expect(screen.getByRole('heading', { level: 1, name: 'Mojo Lab' })).toBeInTheDocument();
    expect(screen.queryByText('Getting Started')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Find A Space' })).not.toBeInTheDocument();
    expect(has(LoginStub)).toBe(true);
    expect(has(WorkspaceCreatorStub)).toBe(false);
  });

  /**
   * Verifies: Find A Space opens the sidebar and stops the click before it reaches the document (which would close it again).
   * Interacts with: ConfigService.sidebar$ (stubbed Subject), a document click listener.
   * Data: a signed-in user; one click.
   */
  it('opens the sidebar from Find A Space', async () => {
    const user = userEvent.setup();
    const { config } = await renderHome(apiUser());
    const opened = recordEmissions(config.sidebar$);
    const documentClicks = vi.fn();
    document.addEventListener('click', documentClicks);

    await user.click(screen.getByRole('button', { name: 'Find A Space' }));
    document.removeEventListener('click', documentClicks);

    expect(opened).toEqual([true]);
    expect(documentClicks).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a last URL saved from an earlier visit is restored on load.
   * Interacts with: ConfigService.lastUrl (stubbed), Router.navigateByUrl (spied).
   * Data: lastUrl topo/ws1/settings.
   */
  it('returns to the last workspace on load', async () => {
    const { navigateByUrl } = await renderHome(apiUser(), 'topo/ws1/settings');

    expect(navigateByUrl.mock.calls).toEqual([['topo/ws1/settings']]);
  });

  /**
   * Verifies: with no saved last URL the home page stays put.
   * Interacts with: ConfigService.lastUrl (stubbed ''), Router.navigateByUrl (spied).
   * Data: no last URL.
   */
  it('stays home when no last URL is saved', async () => {
    const { navigateByUrl } = await renderHome(apiUser());

    expect(navigateByUrl).not.toHaveBeenCalled();
  });
});
