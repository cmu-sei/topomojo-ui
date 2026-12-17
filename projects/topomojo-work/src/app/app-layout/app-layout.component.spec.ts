// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { BehaviorSubject, Subject } from 'rxjs';
import { ApiUser } from '../api/gen/models';
import { AppUserManagerSettings, ConfigService, Settings } from '../config.service';
import { HubState, NotificationService } from '../notification.service';
import { ThemeService } from '../theme.service';
import { renderComponent } from '../test-utils/render-component';
import { apiUser, signedInUserProviders } from '../test-utils/signed-in-user';
import { AppLayoutComponent } from './app-layout.component';

@Component({ selector: 'app-workspace-browser', template: '', standalone: false })
class WorkspaceBrowserStub {}

// The role flags as the API sets them (UserModels.cs): each role includes the ones below it.
const admin = () => apiUser({ role: 'administrator', isAdmin: true, isObserver: true, isCreator: true, isBuilder: true });
const creator = () => apiUser({ role: 'creator', isObserver: true, isCreator: true, isBuilder: true });
const observer = () => apiUser({ role: 'observer', isObserver: true });
const builder = () => apiUser({ role: 'builder', isBuilder: true });

const OPEN_KEY = 'topomojo.sidebar.open';
const PINNED_KEY = 'topomojo.sidebar.pinned';

describe('AppLayoutComponent', () => {
  const root = document.documentElement;

  beforeEach(() => {
    localStorage.clear();
    root.classList.remove('dark-theme');
  });

  afterEach(() => {
    localStorage.clear();
    root.classList.remove('dark-theme');
  });

  interface Options {
    hub?: Partial<HubState>;
    disableExternalLinks?: boolean;
  }

  async function renderLayout(user: ApiUser | null, opts: Options = {}) {
    const session = signedInUserProviders(user);
    // Date as well: the reconnect banner reads the hub state through debounceTime, which checks Date.now.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    // disableExternalLinks comes from settings.json without being declared on Settings.
    const settings: Settings & { disableExternalLinks?: boolean } = {
      appname: 'Mojo Lab',
      oidc: {} as AppUserManagerSettings,
      disableExternalLinks: opts.disableExternalLinks,
    };
    const config = { settings, sidebar$: new Subject<boolean>() } satisfies Pick<ConfigService, 'settings' | 'sidebar$'>;
    const state$ = new BehaviorSubject<HubState>({
      id: '',
      initialized: true,
      connected: true,
      joined: false,
      actors: [],
      ...opts.hub,
    });
    const hub = { state$ } satisfies Pick<NotificationService, 'state$'>;

    const result = await renderComponent(AppLayoutComponent, {
      declarations: [WorkspaceBrowserStub],
      imports: [FontAwesomeModule],
      providers: [
        ...session.providers,
        ThemeService,
        { provide: ConfigService, useValue: config },
        { provide: NotificationService, useValue: hub },
      ],
    });
    session.signIn();
    result.fixture.detectChanges();

    const sidebar = () => result.container.querySelector<HTMLElement>('section.sidebar');
    const footer = () => result.container.querySelector<HTMLElement>('.sidebar-footer');
    const main = () => result.container.querySelector<HTMLElement>('main')!;
    const browser = () => result.fixture.debugElement.query(By.directive(WorkspaceBrowserStub))?.nativeElement as HTMLElement | undefined;
    return { ...result, config, state$, session, sidebar, footer, main, browser };
  }

  describe('navigation bar', () => {
    /**
     * Verifies: the brand shows the app name and links home; Home and About are always offered.
     * Interacts with: ConfigService.settings (stubbed), the real router's routerLink.
     * Data: appname Mojo Lab; a builder.
     */
    it('shows the app name and the Home and About links', async () => {
      await renderLayout(builder());

      expect(screen.getByRole('link', { name: 'Mojo Lab' })).toHaveAttribute('href', '/');
      expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
      expect(screen.getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about');
    });

    /**
     * Verifies: an admin sees the Admin link and not the Observe link.
     * Interacts with: real UserService (ProfileService.register stubbed), the template's role checks.
     * Data: an admin as the API sends it (all role flags set).
     */
    it('shows the Admin link to an admin', async () => {
      await renderLayout(admin());

      expect(screen.getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin');
      expect(screen.queryByRole('link', { name: 'Observe' })).not.toBeInTheDocument();
    });

    /**
     * Verifies: an observer, the nearest role without admin rights, gets no Admin link.
     * Interacts with: real UserService (ProfileService.register stubbed), the template's role checks.
     * Data: an observer (isObserver only).
     */
    it('hides the Admin link from an observer', async () => {
      await renderLayout(observer());

      expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    });

    /**
     * Verifies: an observer (and a creator, whom the API also reports as an observer) sees the Observe link.
     * Interacts with: real UserService (ProfileService.register stubbed), the template's role checks.
     * Data: an observer; a creator.
     */
    it.each([
      ['an observer', observer],
      ['a creator', creator],
    ])('shows the Observe link to %s', async (_who, user) => {
      await renderLayout(user());

      expect(screen.getByRole('link', { name: 'Observe' })).toHaveAttribute('href', '/observe');
    });

    /**
     * Verifies: a builder, the nearest role without observer rights, gets no Observe link.
     * Interacts with: real UserService (ProfileService.register stubbed), the template's role checks.
     * Data: a builder (isBuilder only).
     */
    it('hides the Observe link from a builder', async () => {
      await renderLayout(builder());

      expect(screen.queryByRole('link', { name: 'Observe' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    });

    /**
     * Verifies: an admin, who is also an observer, gets the Admin link in place of Observe.
     * Interacts with: real UserService (ProfileService.register stubbed), the template's role checks.
     * Data: an admin as the API sends it (isObserver set too).
     */
    it('hides the Observe link from an admin', async () => {
      await renderLayout(admin());

      expect(screen.queryByRole('link', { name: 'Observe' })).not.toBeInTheDocument();
    });

    /**
     * Verifies: a signed-in user, whatever the role, gets the Logout link.
     * Interacts with: real UserService (ProfileService.register stubbed).
     * Data: a builder.
     */
    it('offers Logout to a signed-in user', async () => {
      await renderLayout(builder());
      expect(screen.getByRole('link', { name: 'Logout' })).toHaveAttribute('href', '/logout');
    });

    /**
     * Verifies: a signed-out visitor gets no Logout, Admin or Observe link, and no sidebar.
     * Interacts with: real UserService (ProfileService.register returns null).
     * Data: a valid token whose registration returns no user.
     */
    it('shows a signed-out visitor only the public links', async () => {
      const { sidebar, footer } = await renderLayout(null);

      expect(screen.queryByRole('link', { name: 'Logout' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Observe' })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'About' })).toBeInTheDocument();
      expect(sidebar()).toBeNull();
      expect(footer()).toBeNull();
      expect(screen.queryByRole('button', { name: 'Toggle sidebar' })).not.toBeInTheDocument();
    });

    /**
     * Verifies: the theme button switches between light and dark, labelled for the theme it switches to.
     * Interacts with: the real ThemeService (localStorage, <html> class), the matchMedia fake (light OS).
     * Data: a light start; two clicks.
     */
    it('toggles the theme from the navigation bar', async () => {
      const user = userEvent.setup();
      await renderLayout(builder());

      await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
      expect(root).toHaveClass('dark-theme');
      expect(localStorage.getItem('topomojo.theme')).toBe('dark-theme');

      await user.click(screen.getByRole('button', { name: 'Switch to light theme' }));
      expect(root).not.toHaveClass('dark-theme');
      expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument();
    });
  });

  describe('reconnect banner', () => {
    /**
     * Verifies: a signed-in user sees the reconnecting banner when a hub that was up disconnects, after the 500 ms debounce.
     * Interacts with: NotificationService.state$ (stubbed), fake timers.
     * Data: a builder; the hub connected, then disconnected; 499 ms, then 1 ms more.
     */
    it('warns a signed-in user when the hub connection drops', async () => {
      const { fixture, state$ } = await renderLayout(builder());
      expect(screen.queryByText('Attempting re-connection...')).not.toBeInTheDocument();

      state$.next({ ...state$.value, connected: false });
      await vi.advanceTimersByTimeAsync(499);
      fixture.detectChanges();
      expect(screen.queryByText('Attempting re-connection...')).not.toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(1);
      fixture.detectChanges();
      expect(screen.getByText('Attempting re-connection...')).toBeInTheDocument();
    });

    /**
     * Verifies: no banner while connected, before the hub is first initialized, or for a signed-out visitor.
     * Interacts with: NotificationService.state$ (stubbed), fake timers.
     * Data: connected; not yet initialized; signed out with the hub disconnected.
     */
    it.each([
      ['while connected', builder(), { initialized: true, connected: true }],
      ['before the first connection', builder(), { initialized: false, connected: false }],
      ['to a signed-out visitor', null, { initialized: true, connected: false }],
    ])('shows no reconnect banner %s', async (_when, user, hub) => {
      const { fixture } = await renderLayout(user, { hub });

      await vi.advanceTimersByTimeAsync(500);
      fixture.detectChanges();

      expect(screen.queryByText('Attempting re-connection...')).not.toBeInTheDocument();
    });

    /**
     * Verifies: the banner follows the hub state: it clears after a reconnect.
     * Interacts with: NotificationService.state$ (stubbed), fake timers.
     * Data: a builder; disconnected, then connected again.
     */
    it('clears the banner once the hub reconnects', async () => {
      const { fixture, state$ } = await renderLayout(builder(), { hub: { initialized: true, connected: false } });
      await vi.advanceTimersByTimeAsync(500);
      fixture.detectChanges();
      expect(screen.getByText('Attempting re-connection...')).toBeInTheDocument();

      state$.next({ ...state$.value, connected: true });
      await vi.advanceTimersByTimeAsync(500);
      fixture.detectChanges();

      expect(screen.queryByText('Attempting re-connection...')).not.toBeInTheDocument();
    });
  });

  describe('sidebar', () => {
    /**
     * Verifies: a signed-in user starts with the sidebar open and unpinned, showing the workspace browser.
     * Interacts with: localStorage (empty), the workspace browser stub.
     * Data: a builder; nothing saved.
     */
    it('starts open and unpinned', async () => {
      const { sidebar, browser, main, footer } = await renderLayout(builder());

      expect(sidebar()).toHaveClass('sidebar-out');
      expect(browser()!.hidden).toBe(false);
      expect(footer()).toHaveClass('sidebar-out');
      expect(main()).toHaveClass('sidebar-offset-in');
      expect(main()).not.toHaveClass('sidebar-offset-out');
      expect(footer()!.querySelector('fa-icon')).toHaveClass('untack');
    });

    /**
     * Verifies: the saved open and pinned state is restored.
     * Interacts with: localStorage.
     * Data: saved open false, pinned true.
     */
    it('restores the saved sidebar state', async () => {
      localStorage.setItem(OPEN_KEY, 'false');
      localStorage.setItem(PINNED_KEY, 'true');

      const { sidebar, browser, main } = await renderLayout(builder());

      expect(sidebar()).toHaveClass('sidebar-in');
      expect(browser()!.hidden).toBe(true);
      expect(main()).toHaveClass('sidebar-offset-in');
      expect(screen.queryByRole('button', { name: 'Toggle pin sidebar' })).not.toBeInTheDocument();
    });

    /**
     * Verifies: the toggle button closes and reopens the sidebar and saves the state each time.
     * Interacts with: localStorage, the workspace browser stub.
     * Data: a builder; two clicks on Toggle sidebar.
     */
    it('toggles the sidebar and saves the state', async () => {
      const user = userEvent.setup();
      const { sidebar, browser } = await renderLayout(builder());

      await user.click(screen.getByRole('button', { name: 'Toggle sidebar' }));
      expect(sidebar()).toHaveClass('sidebar-in');
      expect(browser()!.hidden).toBe(true);
      expect(localStorage.getItem(OPEN_KEY)).toBe('false');
      expect(localStorage.getItem(PINNED_KEY)).toBe('false');

      await user.click(screen.getByRole('button', { name: 'Toggle sidebar' }));
      expect(sidebar()).toHaveClass('sidebar-out');
      expect(localStorage.getItem(OPEN_KEY)).toBe('true');
    });

    /**
     * Verifies: pinning keeps the page beside the open sidebar and saves it; unpinning undoes it.
     * Interacts with: localStorage, the main element's offset classes, the thumbtack icon.
     * Data: a builder; two clicks on Toggle pin sidebar.
     */
    it('pins and unpins the open sidebar', async () => {
      const user = userEvent.setup();
      const { main, footer } = await renderLayout(builder());

      await user.click(screen.getByRole('button', { name: 'Toggle pin sidebar' }));
      expect(main()).toHaveClass('sidebar-offset-out');
      expect(main()).not.toHaveClass('sidebar-offset-in');
      expect(footer()!.querySelector('fa-icon')).not.toHaveClass('untack');
      expect(localStorage.getItem(PINNED_KEY)).toBe('true');
      expect(localStorage.getItem(OPEN_KEY)).toBe('true');

      await user.click(screen.getByRole('button', { name: 'Toggle pin sidebar' }));
      expect(main()).toHaveClass('sidebar-offset-in');
      expect(localStorage.getItem(PINNED_KEY)).toBe('false');
    });

    /**
     * Verifies: Enter or Space on the sidebar footer flips both pinned and open; other keys do nothing.
     * Interacts with: the footer's keyup handler, localStorage.
     * Data: a builder; Enter, then Space, then x on the focused footer.
     */
    it('flips pin and open from the keyboard on the footer', async () => {
      const user = userEvent.setup();
      const { sidebar, footer } = await renderLayout(builder());
      const panel = screen.getByLabelText('toggle pin and close for left panel');

      panel.focus();
      await user.keyboard('{Enter}');
      expect(sidebar()).toHaveClass('sidebar-in');
      expect(localStorage.getItem(OPEN_KEY)).toBe('false');
      expect(localStorage.getItem(PINNED_KEY)).toBe('true');

      await user.keyboard(' ');
      expect(sidebar()).toHaveClass('sidebar-out');
      expect(localStorage.getItem(PINNED_KEY)).toBe('false');

      await user.keyboard('x');
      expect(sidebar()).toHaveClass('sidebar-out');
      expect(footer()).toHaveClass('sidebar-out');
    });

    /**
     * Verifies: a request on ConfigService.sidebar$ (the home page's Find A Space) opens the sidebar and saves it.
     * Interacts with: ConfigService.sidebar$ (stubbed Subject), localStorage.
     * Data: the sidebar saved closed; sidebar$ emits true.
     */
    it('opens when another page asks for the sidebar', async () => {
      localStorage.setItem(OPEN_KEY, 'false');
      const { config, fixture, sidebar } = await renderLayout(builder());

      config.sidebar$.next(true);
      fixture.detectChanges();

      expect(sidebar()).toHaveClass('sidebar-out');
      expect(localStorage.getItem(OPEN_KEY)).toBe('true');
    });

    /**
     * Verifies: a click outside an open, unpinned sidebar closes it; a click inside does not.
     * Interacts with: the document click listener, localStorage.
     * Data: a builder; a click in the sidebar, then one on the page.
     */
    it('closes an unpinned sidebar on a click outside it', async () => {
      const user = userEvent.setup();
      const { sidebar, main } = await renderLayout(builder());

      await user.click(sidebar()!);
      expect(sidebar()).toHaveClass('sidebar-out');

      await user.click(main());
      expect(sidebar()).toHaveClass('sidebar-in');
      expect(localStorage.getItem(OPEN_KEY)).toBe('false');
    });

    /**
     * Verifies: a pinned sidebar stays open on a click outside it.
     * Interacts with: the document click listener.
     * Data: a builder with the sidebar saved open and pinned; a click on the page.
     */
    it('keeps a pinned sidebar open on a click outside it', async () => {
      const user = userEvent.setup();
      localStorage.setItem(PINNED_KEY, 'true');
      const { sidebar, main } = await renderLayout(builder());

      await user.click(main());

      expect(sidebar()).toHaveClass('sidebar-out');
    });

    /**
     * Verifies: Ctrl-L toggles the sidebar, Ctrl-O opens it, and keys without Ctrl do nothing.
     * Interacts with: the document keydown listener, localStorage.
     * Data: a builder; Ctrl-L, Ctrl-O, Ctrl-O, then a plain l.
     */
    it('toggles and opens the sidebar with Ctrl-L and Ctrl-O', async () => {
      const user = userEvent.setup();
      const { sidebar, fixture } = await renderLayout(builder());

      await user.keyboard('{Control>}l{/Control}');
      fixture.detectChanges();
      expect(sidebar()).toHaveClass('sidebar-in');
      expect(localStorage.getItem(OPEN_KEY)).toBe('false');

      await user.keyboard('{Control>}o{/Control}');
      fixture.detectChanges();
      expect(sidebar()).toHaveClass('sidebar-out');
      await user.keyboard('{Control>}o{/Control}');
      fixture.detectChanges();
      expect(sidebar()).toHaveClass('sidebar-out');

      await user.keyboard('l');
      fixture.detectChanges();
      expect(sidebar()).toHaveClass('sidebar-out');
      expect(localStorage.getItem(OPEN_KEY)).toBe('true');
    });

    /**
     * Verifies: Ctrl-H navigates home.
     * Interacts with: the document keydown listener, Router.navigate (spied).
     * Data: a builder; Ctrl-H.
     */
    it('goes home with Ctrl-H', async () => {
      const user = userEvent.setup();
      await renderLayout(builder());
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      await user.keyboard('{Control>}h{/Control}');

      expect(navigate.mock.calls).toEqual([[['/']]]);
    });

    /**
     * Verifies: the open sidebar's footer links the Crucible site with the logo for the current theme.
     * Interacts with: ConfigService.settings (external links allowed), the real ThemeService (saved theme).
     * Data: a builder; the light theme, then (separately) a saved dark theme.
     */
    it.each([
      ['light-theme', 'assets/img/crucible-logo-light.png'],
      ['dark-theme', 'assets/img/crucible-logo-dark.png'],
    ])('links the Crucible site from the sidebar footer (%s)', async (theme, logo) => {
      localStorage.setItem('topomojo.theme', theme);
      await renderLayout(builder());

      const link = screen.getByRole('link', { name: 'Open Crucible Framework site' });
      expect(link).toHaveAttribute('href', 'https://cmu-sei.github.io/crucible/');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(within(link).getByRole('img', { name: 'Part of the Crucible Framework' })).toHaveAttribute('src', logo);
    });

    /**
     * Verifies: with external links disabled the footer shows the logo without a link.
     * Interacts with: ConfigService.settings (disableExternalLinks).
     * Data: a builder; disableExternalLinks true.
     */
    it('shows the logo without a link when external links are disabled', async () => {
      await renderLayout(builder(), { disableExternalLinks: true });

      expect(screen.queryByRole('link', { name: 'Open Crucible Framework site' })).not.toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'Part of the Crucible Framework' })).toHaveAttribute('src', 'assets/img/crucible-logo-light.png');
    });
  });
});
