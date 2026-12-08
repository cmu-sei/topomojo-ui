// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, it, expect, vi, type Mock } from 'vitest';
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Params } from '@angular/router';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { getDefaults, marked } from 'marked';
import { MarkdownModule, MARKED_OPTIONS } from 'ngx-markdown';
import { Observable, of, Subject, throwError } from 'rxjs';
import { ClipboardService } from 'projects/topomojo-work/src/app/clipboard.service';
import { activatedRouteStub } from 'projects/topomojo-work/src/app/test-utils/activated-route';
import { CountdownPipe } from 'projects/topomojo-work/src/app/utility/countdown.pipe';
import { SpinnerComponent } from 'projects/topomojo-work/src/app/utility/spinner/spinner.component';
import { renderComponent } from './test-utils/render-component';
import { GameState } from './api.models';
import { ApiService, markedOptionsFactory } from './api.service';
import { AppComponent } from './app.component';
import { SpacesPipe } from './spaces.pipe';
import { ConfirmButtonComponent } from './utility/confirm-button/confirm-button.component';

// The banner fetches the main app's settings; its own spec covers it.
@Component({ selector: 'app-classification-banner', template: '', standalone: false })
class ClassificationBannerStub {}

const NOW = new Date('2026-06-01T12:00:00Z');
const NEVER_SET = new Date('0001-01-01T00:00:00Z');
const GAMESPACE_ID = 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff';

function at(offsetMs: number): Date {
  return new Date(NOW.valueOf() + offsetMs);
}

/** A gamespace as GET /api/gamespace/{id} returns it; the TimeWindow fields are recomputed by the component. */
function gameState(overrides: Partial<GameState> = {}): GameState {
  return {
    id: GAMESPACE_ID,
    name: 'Network Lab',
    startTime: NEVER_SET,
    endTime: NEVER_SET,
    expirationTime: at(60 * 60_000),
    markdown: '',
    vms: [
      { id: 'vm-1', name: 'kali', isRunning: true },
      { id: 'vm-2', name: 'server', isRunning: true },
    ],
    isBefore: false,
    isDuring: false,
    isAfter: false,
    window: 0,
    countdown: 0,
    ...overrides,
  };
}

const notStarted = () => gameState();
const running = (overrides: Partial<GameState> = {}) =>
  gameState({ startTime: at(-5 * 60_000), expirationTime: at(45_000), ...overrides });
const ended = () => gameState({ startTime: at(-60 * 60_000), endTime: at(-60_000), expirationTime: at(-60_000) });

type ApiStub = Pick<ApiService, 'login' | 'launch' | 'start' | 'stop' | 'complete' | 'invite' | 'enlist' | 'openConsole'>;
type ApiMocks = { [K in keyof ApiStub]: Mock<ApiStub[K]> };

function apiStub(overrides: Partial<ApiMocks> = {}): ApiMocks {
  const stub = {
    login: vi.fn<ApiStub['login']>(() => of({})),
    launch: vi.fn<ApiStub['launch']>(() => of(notStarted())),
    start: vi.fn<ApiStub['start']>(() => of(running())),
    stop: vi.fn<ApiStub['stop']>(() => of(notStarted())),
    complete: vi.fn<ApiStub['complete']>(() => of(ended())),
    invite: vi.fn<ApiStub['invite']>(() => of({ id: 1, code: 'JOIN42' })),
    enlist: vi.fn<ApiStub['enlist']>(() => of({ gamespaceId: 'g2', token: 'tok' })),
    openConsole: vi.fn<ApiStub['openConsole']>(),
  } satisfies ApiStub;
  return { ...stub, ...overrides };
}

describe('AppComponent', () => {
  beforeEach(() => {
    // rxjs schedules on setInterval (the asyncScheduler the actions use, timer(0, 1000), the 30-minute
    // login interval, the 3 s copied indicator); Date drives the time window. setTimeout stays real for
    // Testing Library and ngx-markdown.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    // ngx-markdown and markedOptionsFactory configure marked's shared default instance.
    marked.setOptions(getDefaults());
  });

  async function renderApp(options: { params?: Params; api?: ReturnType<typeof apiStub> } = {}) {
    const api = options.api ?? apiStub();
    const clipboard = { copyToClipboard: vi.fn() } satisfies Pick<ClipboardService, 'copyToClipboard'>;
    const { route } = activatedRouteStub(options.params ?? {});
    const result = await renderComponent(AppComponent, {
      declarations: [ClassificationBannerStub, SpinnerComponent, ConfirmButtonComponent, SpacesPipe, CountdownPipe],
      imports: [
        CommonModule,
        FontAwesomeModule,
        MarkdownModule.forRoot({ markedOptions: { provide: MARKED_OPTIONS, useFactory: markedOptionsFactory } }),
      ],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: ClipboardService, useValue: clipboard },
        { provide: ActivatedRoute, useValue: route },
      ],
    });
    /** Runs the app's timers forward and re-renders. */
    const advance = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      result.fixture.detectChanges();
    };
    // The actions start on the async scheduler and the clock emits at 0 ms.
    await advance(0);
    return { ...result, api, clipboard, advance };
  }

  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders, a stubbed ApiService.
   * Data: no query parameters.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderApp();

    expect(fixture.componentInstance).toBeInstanceOf(AppComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });
  /**
   * Verifies: a launch link (?t=ticket&g=gamespace) logs in with the ticket, then loads that gamespace, in that
   * order, while the spinner shows until it arrives.
   * Interacts with: ActivatedRoute query params, ApiService.login then ApiService.launch.
   * Data: t=ticket-1, g=the gamespace id.
   */
  it('logs in with the ticket and then loads the gamespace', async () => {
    const launched = new Subject<GameState>();
    const api = apiStub({ launch: vi.fn(() => launched.asObservable()) });
    const { container, advance } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    expect(api.login).toHaveBeenCalledWith('ticket-1');
    expect(api.launch).toHaveBeenCalledWith(GAMESPACE_ID);
    expect(api.login.mock.invocationCallOrder[0]).toBeLessThan(api.launch.mock.invocationCallOrder[0]);
    expect(container.querySelector('main app-spinner')).toBeInTheDocument();

    launched.next(notStarted());
    await advance(0);

    expect(container.querySelector('main app-spinner')).not.toBeInTheDocument();
    expect(screen.getByText('Support Code: a1b2c3d4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Deploy/ })).toBeInTheDocument();
  });

  /**
   * Verifies: a failed ticket login is ignored and the gamespace is still requested (the session cookie may
   * already be valid).
   * Interacts with: ApiService.login (fails), ApiService.launch.
   * Data: login answers 401.
   */
  it('still loads the gamespace when the ticket login fails', async () => {
    const api = apiStub({
      login: vi.fn(() => throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' }))),
    });
    await renderApp({ params: { t: 'stale', g: GAMESPACE_ID }, api });

    expect(api.launch).toHaveBeenCalledWith(GAMESPACE_ID);
    expect(screen.getByText('Support Code: a1b2c3d4')).toBeInTheDocument();
  });

  /**
   * Verifies: a failed gamespace load shows the API's error message, split into words, or the HTTP status text
   * when the API sent no message; the join form shows below it.
   * Interacts with: ApiService.launch (fails), SpacesPipe.
   * Data: a 404 with message GamespaceNotFound; a 502 with no body.
   */
  it.each([
    ['the API message', new HttpErrorResponse({ status: 404, statusText: 'Not Found', error: { message: 'GamespaceNotFound' } }), 'Gamespace Not Found'],
    ['the status text', new HttpErrorResponse({ status: 502, statusText: 'BadGateway' }), 'Bad Gateway'],
  ])('shows %s when the gamespace fails to load', async (_label, error, shown) => {
    const api = apiStub({ launch: vi.fn(() => throwError(() => error)) });
    await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    expect(screen.getByRole('heading', { level: 1, name: shown })).toHaveClass('text-danger');
    expect(screen.queryByText(/Support Code/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Join' })).toBeInTheDocument();
  });

  /**
   * Verifies: without both a ticket and a gamespace, nothing is requested and the join form shows, with the
   * invitation code from ?c= filled in.
   * Interacts with: ActivatedRoute query params, ApiService (no calls).
   * Data: ?c=JOIN42 only; ?g= without ?t=.
   */
  it.each([
    [{ c: 'JOIN42' }, 'JOIN42'],
    [{ g: GAMESPACE_ID }, ''],
  ])('shows the join form for query %o', async (params, code) => {
    const { api } = await renderApp({ params });

    expect(api.login).not.toHaveBeenCalled();
    expect(api.launch).not.toHaveBeenCalled();
    expect(screen.getByText('To join an existing gamespace, submit the following information:')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('code')).toHaveValue(code);
    expect(screen.queryByText(/Support Code/)).not.toBeInTheDocument();
  });

  /**
   * Verifies: both join-form labels point at the name field, because the two inputs share the id name-input
   * (current behavior).
   * Interacts with: the join form's labels and inputs.
   * Data: no query parameters.
   */
  it('associates the Invitation label with the name field (current behavior)', async () => {
    await renderApp();

    // Current behavior; see the defects list.
    expect(screen.getByLabelText('Invitation')).toBe(screen.getByPlaceholderText('player name'));
    expect(screen.getByLabelText('Name')).toBe(screen.getByPlaceholderText('player name'));
  });

  /**
   * Verifies: Join enlists with the typed name and invitation code. The success handler then sets
   * window.location.search to the new gamespace's launch link, which jsdom ignores silently, so the redirect
   * itself is not asserted here.
   * Interacts with: userEvent, ApiService.enlist.
   * Data: name Pat, code JOIN42 from ?c=.
   */
  it('enlists with the name and invitation code', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp({ params: { c: 'JOIN42' } });

    await user.type(screen.getByPlaceholderText('player name'), 'Pat');
    await user.click(screen.getByRole('button', { name: 'Join' }));

    expect(api.enlist).toHaveBeenCalledTimes(1);
    expect(api.enlist).toHaveBeenCalledWith({ code: 'JOIN42', name: 'Pat' });
  });

  /**
   * Verifies: Join does nothing until both a name and a code are entered.
   * Interacts with: userEvent, ApiService.enlist.
   * Data: a code without a name; a name without a code.
   */
  it.each([
    [{ c: 'JOIN42' }, ''],
    [{}, 'Pat'],
  ])('does not enlist with params %o and name "%s"', async (params, name) => {
    const user = userEvent.setup();
    const { api } = await renderApp({ params });

    if (name) {
      await user.type(screen.getByPlaceholderText('player name'), name);
    }
    await user.click(screen.getByRole('button', { name: 'Join' }));

    expect(api.enlist).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a failed enlist shows the API's message split into words.
   * Interacts with: userEvent, ApiService.enlist (fails), SpacesPipe.
   * Data: a 400 with message InvalidInvitationCode.
   */
  it('shows the enlist error', async () => {
    const user = userEvent.setup();
    const api = apiStub({
      enlist: vi.fn(() =>
        throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'InvalidInvitationCode' } })),
      ),
    });
    await renderApp({ params: { c: 'BAD' }, api });

    await user.type(screen.getByPlaceholderText('player name'), 'Pat');
    await user.click(screen.getByRole('button', { name: 'Join' }));

    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Invalid Invitation Code');
  });

  /**
   * Verifies: before the session starts only Deploy, the VM tiles and the support code show; once the clock
   * passes the start time the session controls replace Deploy, without another request.
   * Interacts with: the component's 1 s clock (fake timers), TimeWindow.
   * Data: a gamespace starting 2 s from now.
   */
  it('switches from Deploy to the session controls when the start time passes', async () => {
    const api = apiStub({ launch: vi.fn(() => of(gameState({ startTime: at(2_000) }))) });
    const { advance } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    expect(screen.getByRole('button', { name: /Deploy/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Generate Invite/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /End Session/ })).not.toBeInTheDocument();

    await advance(3_000);

    expect(screen.queryByRole('button', { name: /Deploy/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Generate Invite/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /End Session/ })).toBeInTheDocument();
    expect(api.launch).toHaveBeenCalledTimes(1);
  });

  /**
   * Verifies: the countdown to the gamespace's expiration time counts down every second.
   * Interacts with: the component's 1 s clock (fake timers), CountdownPipe.
   * Data: a running gamespace expiring in 45 s, then 1 s and 40 s later.
   */
  it('counts down to the expiration time every second', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running())) });
    const { advance } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    expect(screen.getByText('Session ends in 45s')).toBeInTheDocument();

    await advance(1_000);
    expect(screen.getByText('Session ends in 44s')).toBeInTheDocument();

    await advance(40_000);
    expect(screen.getByText('Session ends in 4s')).toBeInTheDocument();
  });

  /**
   * Verifies: an ended gamespace shows Session Over and no session controls.
   * Interacts with: TimeWindow over startTime and endTime.
   * Data: a gamespace that ended a minute ago.
   */
  it('shows Session Over for an ended gamespace', async () => {
    const api = apiStub({ launch: vi.fn(() => of(ended())) });
    await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    expect(screen.getByText('Session Over')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Deploy/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Generate Invite/ })).not.toBeInTheDocument();
  });

  /**
   * Verifies: Deploy starts the gamespace, hides the controls behind a spinner while the request runs, and then
   * shows the started session.
   * Interacts with: userEvent, ApiService.start.
   * Data: a gamespace not started yet; start answers with a running gamespace.
   */
  it('deploys the gamespace', async () => {
    const started = new Subject<GameState>();
    const api = apiStub({ start: vi.fn(() => started.asObservable()) });
    const user = userEvent.setup();
    const { container, advance } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    await user.click(screen.getByRole('button', { name: /Deploy/ }));

    expect(api.start).toHaveBeenCalledWith(GAMESPACE_ID);
    expect(screen.queryByRole('button', { name: /Deploy/ })).not.toBeInTheDocument();
    expect(container.querySelector('.nav-top app-spinner')).toBeInTheDocument();

    started.next(running());
    await advance(0);

    expect(container.querySelector('.nav-top app-spinner')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Generate Invite/ })).toBeInTheDocument();
    expect(screen.getByText('Session ends in 45s')).toBeInTheDocument();
  });

  /**
   * Verifies: End Session asks for confirmation, then completes the gamespace and shows Session Over.
   * Interacts with: userEvent, the real ConfirmButtonComponent, ApiService.complete.
   * Data: a running gamespace; complete answers with an ended one.
   */
  it('ends the session after confirmation', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running())) });
    const user = userEvent.setup();
    await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    await user.click(screen.getByRole('button', { name: /End Session/ }));
    expect(api.complete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(api.complete).toHaveBeenCalledWith(GAMESPACE_ID);
    expect(screen.getByText('Session Over')).toBeInTheDocument();
  });

  /**
   * Verifies: stop() stops the gamespace and shows the state the API returns (no control in the template
   * calls it, so the test calls the public method).
   * Interacts with: ApiService.stop.
   * Data: a running gamespace; stop answers with one not started.
   */
  it('stops the gamespace through stop()', async () => {
    const state = running();
    const api = apiStub({ launch: vi.fn(() => of(state)) });
    const { fixture } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    fixture.componentInstance.stop(state);
    fixture.detectChanges();

    expect(api.stop).toHaveBeenCalledWith(GAMESPACE_ID);
    expect(screen.getByRole('button', { name: /Deploy/ })).toBeInTheDocument();
  });

  /**
   * Verifies: each VM shows as a tile with its name, and clicking it opens that VM's console for this gamespace.
   * Interacts with: userEvent, ApiService.openConsole.
   * Data: a running gamespace with VMs kali and server.
   */
  it('opens a VM console from its tile', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running())) });
    const user = userEvent.setup();
    const { container } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });
    const tiles = within(container.querySelector<HTMLElement>('.vms')!);

    expect(tiles.getByText('kali')).toBeInTheDocument();
    await user.click(tiles.getByText('server'));

    expect(api.openConsole).toHaveBeenCalledTimes(1);
    expect(api.openConsole).toHaveBeenCalledWith('server', GAMESPACE_ID);
  });

  /**
   * Verifies: a VM without a name opens nothing.
   * Interacts with: userEvent, ApiService.openConsole.
   * Data: a running gamespace whose only VM has no name.
   */
  it('opens nothing for a VM without a name', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running({ vms: [{ id: 'vm-9' }] }))) });
    const user = userEvent.setup();
    const { container } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    await user.click(container.querySelector<HTMLElement>('.vms .btn')!);

    expect(api.openConsole).not.toHaveBeenCalled();
  });

  /**
   * Verifies: the VM tiles and Copy Link are clickable elements without a button role, so keyboard and screen
   * reader users cannot reach them (current behavior).
   * Interacts with: the rendered VM tiles and invite link.
   * Data: a running gamespace with an invite generated.
   */
  it('renders the VM tiles and Copy Link without a button role (current behavior)', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running())) });
    const user = userEvent.setup();
    await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });
    await user.click(screen.getByRole('button', { name: /Generate Invite/ }));

    // Current behavior; see the defects list.
    expect(screen.getByText('kali')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /kali/ })).not.toBeInTheDocument();
    expect(screen.getByText('Copy Link')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy Link/ })).not.toBeInTheDocument();
  });

  /**
   * Verifies: Generate Invite requests a code and offers a Copy Link that copies this page's URL with ?c=code;
   * the copied indicator shows for 3 s and a second click meanwhile copies nothing more.
   * Interacts with: userEvent, ApiService.invite, ClipboardService.copyToClipboard, the 3 s timer (fake).
   * Data: a running gamespace; invite answers code JOIN42.
   */
  it('copies the invite link and shows it was copied for 3 seconds', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running())) });
    const user = userEvent.setup();
    const { container, clipboard, advance } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    expect(screen.queryByText('Copy Link')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Generate Invite/ }));
    expect(api.invite).toHaveBeenCalledWith(GAMESPACE_ID);

    await user.click(screen.getByText('Copy Link'));

    expect(clipboard.copyToClipboard).toHaveBeenCalledWith(`${location.origin}${location.pathname}?c=JOIN42`);
    expect(container.querySelector('.text-success [data-icon="clipboard-check"]')).toBeInTheDocument();

    await user.click(screen.getByText('Copy Link'));
    expect(clipboard.copyToClipboard).toHaveBeenCalledTimes(1);

    await user.unhover(screen.getByText('Copy Link'));
    await advance(3_000);
    expect(container.querySelector('[data-icon="clipboard-check"]')).not.toBeInTheDocument();
    expect(container.querySelector('.text-success')).not.toBeInTheDocument();
  });

  /**
   * Verifies: hovering Copy Link shows the plain clipboard icon before anything is copied.
   * Interacts with: userEvent hover and unhover.
   * Data: a running gamespace with an invite generated.
   */
  it('shows the clipboard icon while hovering Copy Link', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running())) });
    const user = userEvent.setup();
    const { container } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });
    await user.click(screen.getByRole('button', { name: /Generate Invite/ }));

    await user.hover(screen.getByText('Copy Link'));
    expect(container.querySelector('[data-icon="clipboard"]')).toBeInTheDocument();

    await user.unhover(screen.getByText('Copy Link'));
    expect(container.querySelector('[data-icon="clipboard"]')).not.toBeInTheDocument();
  });

  /**
   * Verifies: an invite answer without a code offers no Copy Link.
   * Interacts with: userEvent, ApiService.invite.
   * Data: invite answers {}.
   */
  it('offers no link when the invite has no code', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running())), invite: vi.fn(() => of({})) });
    const user = userEvent.setup();
    await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    await user.click(screen.getByRole('button', { name: /Generate Invite/ }));

    expect(api.invite).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Copy Link')).not.toBeInTheDocument();
  });

  /**
   * Verifies: every 30 minutes the component logs in again with an empty ticket, to refresh the session cookie.
   * Interacts with: the 30-minute interval (fake timers), ApiService.login.
   * Data: no query parameters; 30 and 60 minutes pass.
   */
  it('refreshes the login every 30 minutes', async () => {
    const { api, advance } = await renderApp();
    expect(api.login).not.toHaveBeenCalled();

    await advance(30 * 60_000);
    expect(api.login.mock.calls).toEqual([['']]);

    await advance(30 * 60_000);
    expect(api.login.mock.calls).toEqual([[''], ['']]);
  });

  /**
   * Verifies: the gamespace's markdown renders as HTML.
   * Interacts with: the real MarkdownModule with markedOptionsFactory.
   * Data: a running gamespace whose markdown has a heading and a paragraph.
   */
  it('renders the gamespace markdown', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running({ markdown: '# Lab 1\n\nFind the flag.' }))) });
    await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });

    expect(await screen.findByRole('heading', { level: 1, name: 'Lab 1' })).toBeInTheDocument();
    expect(screen.getByText('Find the flag.')).toBeInTheDocument();
  });

  /**
   * Verifies: Ctrl+J toggles a raw JSON view of the gamespace state.
   * Interacts with: userEvent keyboard on the document.
   * Data: a running gamespace.
   */
  it('toggles the state details with Ctrl+J', async () => {
    const api = apiStub({ launch: vi.fn(() => of(running())) });
    const user = userEvent.setup();
    const { container } = await renderApp({ params: { t: 'ticket-1', g: GAMESPACE_ID }, api });
    expect(container.querySelector('pre')).not.toBeInTheDocument();

    await user.keyboard('{Control>}j{/Control}');
    expect(container.querySelector('pre')).toHaveTextContent(`"id": "${GAMESPACE_ID}"`);

    await user.keyboard('{Control>}j{/Control}');
    expect(container.querySelector('pre')).not.toBeInTheDocument();
  });
});
