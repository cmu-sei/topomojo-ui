// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { Component, CUSTOM_ELEMENTS_SCHEMA, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertModule } from 'ngx-bootstrap/alert';
import { NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { renderComponent } from '../test-utils/render-component';
import { activatedRouteStub } from '../test-utils/activated-route';
import { ApiStub } from '../test-utils/api-stub';
import { captureUnhandledRxErrors } from '../test-utils/unhandled-rx-errors';
import { Gamespace, GameState, GamespaceRegistration, JoinCode } from '../api/gen/models';
import { GamespaceService } from '../api/gamespace.service';
import { GeneratedGamespaceService } from '../api/gen/gamespace.service';
import { ConfigService } from '../config.service';
import { ClipboardService } from '../clipboard.service';
import { HubEvent, NotificationService } from '../notification.service';
import { ConfirmButtonComponent } from '../utility/confirm-button/confirm-button.component';
import { ErrorDivComponent } from '../utility/error-div/error-div.component';
import { SpinnerComponent } from '../utility/spinner/spinner.component';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { ClockPipe } from '../utility/clock.pipe';
import { GamespaceComponent } from './gamespace.component';

@Component({ selector: 'app-presence-bar', template: '', standalone: false })
class PresenceBarStub {}

@Component({ selector: 'app-gamespace-state', template: '', standalone: false })
class GamespaceStateStub {
  @Input() game!: GameState;
}

const NOW = new Date('2026-12-08T12:00:00Z');
const MINUTE = 60_000;
const NEVER_ENDED = '0001-01-01T00:00:00+00:00';

/** The real GameState transform (session window, game over), as the API services apply it. */
const transform = (g: GameState | Gamespace) => GeneratedGamespaceService.prototype.transform.call(null, g);

/** A GameState as the API sends it (ISO dates, no session), for a session that starts at the given offset. */
function apiGame(overrides: Record<string, unknown> = {}, startOffsetMinutes = -10): GameState {
  const start = new Date(NOW.valueOf() + startOffsetMinutes * MINUTE);
  return {
    id: 'gs-1',
    name: 'Packet Hunt',
    slug: 'packet-hunt',
    audience: '',
    managerId: 'user-1',
    managerName: 'Test User',
    whenCreated: start.toISOString(),
    startTime: startOffsetMinutes > 0 ? '0001-01-01T00:00:00+00:00' : start.toISOString(),
    endTime: NEVER_ENDED,
    expirationTime: new Date(start.valueOf() + 60 * MINUTE).toISOString(),
    isActive: startOffsetMinutes <= 0,
    players: [],
    vms: [],
    ...overrides,
  } as unknown as GameState;
}

describe('GamespaceComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only), a NotificationService with no events,
   *   a GamespaceService whose loads never answer.
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const hub = { gameEvents: new Subject<HubEvent>(), leaveChannel: () => Promise.resolve() } satisfies Pick<NotificationService, 'gameEvents' | 'leaveChannel'>;
    // NEVER: the smoke test needs no loaded game.
    const gamespaceApi = { load: () => NEVER, preview: () => NEVER } satisfies ApiStub<GamespaceService>;
    const { fixture } = await renderComponent(GamespaceComponent, {
      providers: [
        { provide: NotificationService, useValue: hub },
        { provide: GamespaceService, useValue: gamespaceApi },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(GamespaceComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  describe('with a gamespace', () => {
    beforeEach(() => {
      // Date too: the session window and its countdown are computed from Date.now().
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
      vi.setSystemTime(NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    async function renderGamespace(options: { load?: GameState | Error; preview?: GameState; api?: ApiStub<GamespaceService> } = {}) {
      const route = activatedRouteStub({}, { id: 'gs-1' });
      const respond = (value: GameState | Error | undefined): Observable<GameState> =>
        value instanceof Error ? throwError(() => value) : of(transform(structuredClone(value ?? apiGame())) as GameState);
      const gamespaceApi = {
        load: vi.fn((_id: string) => respond(options.load)),
        preview: vi.fn((_id: string) => respond(options.preview ?? ({} as GameState))),
        register: vi.fn((_model: GamespaceRegistration) => respond(apiGame())),
        complete: vi.fn((_id: string) => respond(apiGame({ endTime: NOW.toISOString(), isActive: false }))),
        invite: vi.fn((_id: string): Observable<JoinCode> => of({ id: 'gs-1', code: 'J0INC0DE' })),
        transform: vi.fn(transform),
        ...options.api,
      } satisfies ApiStub<GamespaceService>;
      const gameEvents = new Subject<HubEvent>();
      const hub = {
        gameEvents,
        joinChannel: vi.fn((_id: string) => Promise.resolve()),
        leaveChannel: vi.fn(() => Promise.resolve()),
      } satisfies Pick<NotificationService, 'gameEvents' | 'joinChannel' | 'leaveChannel'>;
      const config = { externalUrl: vi.fn((path: string) => `https://topomojo.test${path}`) } satisfies Pick<ConfigService, 'externalUrl'>;
      const clipboard = { copyToClipboard: vi.fn() } satisfies Pick<ClipboardService, 'copyToClipboard'>;
      const result = await renderComponent(GamespaceComponent, {
        declarations: [PresenceBarStub, GamespaceStateStub, ConfirmButtonComponent, ErrorDivComponent, SpinnerComponent, CamelspacePipe, ClockPipe],
        imports: [CommonModule, FontAwesomeModule, AlertModule],
        providers: [
          { provide: ActivatedRoute, useValue: route.route },
          { provide: GamespaceService, useValue: gamespaceApi },
          { provide: NotificationService, useValue: hub },
          { provide: ConfigService, useValue: config },
          { provide: ClipboardService, useValue: clipboard },
        ],
      });
      const settle = async (ms = 0) => {
        await vi.advanceTimersByTimeAsync(ms);
        result.fixture.detectChanges();
      };
      await settle();
      const stateView = () => result.fixture.debugElement.query(By.directive(GamespaceStateStub))?.componentInstance as GamespaceStateStub | undefined;
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      return { ...result, gamespaceApi, hub, gameEvents, config, clipboard, stateView, settle, user };
    }

    function clocks(container: HTMLElement): string[] {
      return Array.from(container.querySelectorAll('.clock')).map(c => c.textContent!.trim());
    }

    /**
     * Verifies: the page loads the routed gamespace and its preview, shows the loaded game with the presence
     * bar, joins the game's hub channel when it is active, and passes the game to the state view.
     * Interacts with: GamespaceService.load/preview, NotificationService.joinChannel, the state view stub.
     * Data: route id gs-1; an active gamespace that started 10 minutes ago and ends in 50.
     */
    it('loads the routed gamespace and joins its channel', async () => {
      const { gamespaceApi, hub, stateView, fixture } = await renderGamespace();

      expect(gamespaceApi.load).toHaveBeenCalledExactlyOnceWith('gs-1');
      expect(gamespaceApi.preview).toHaveBeenCalledExactlyOnceWith('gs-1');
      expect(hub.joinChannel).toHaveBeenCalledExactlyOnceWith('gs-1');
      expect(stateView()?.game).toMatchObject({ id: 'gs-1', name: 'Packet Hunt' });
      expect(fixture.debugElement.query(By.directive(PresenceBarStub))).not.toBeNull();
    });

    /**
     * Verifies: when the gamespace cannot be loaded (the user has not launched it), the preview is shown
     * instead, with Start, and no channel is joined.
     * Interacts with: GamespaceService.load (fails)/preview, NotificationService.joinChannel.
     * Data: load fails with a 404; the preview is a workspace that has not started.
     */
    it('falls back to the preview and offers Start when there is no gamespace yet', async () => {
      const { hub, stateView } = await renderGamespace({
        load: new HttpErrorResponse({ status: 404 }),
        preview: apiGame({ id: 'ws-1', name: 'Packet Hunt (preview)' }, 30),
      });

      expect(stateView()?.game).toMatchObject({ id: 'ws-1', name: 'Packet Hunt (preview)' });
      expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'End' })).not.toBeInTheDocument();
      expect(hub.joinChannel).not.toHaveBeenCalled();
    });

    /**
     * Verifies: Start (after confirming) registers the gamespace for the routed resource with the default
     * settings, joins its channel, and shows the running game.
     * Interacts with: the real ConfirmButtonComponent, GamespaceService.register, NotificationService.joinChannel.
     * Data: a preview that has not started; register returns an active gamespace.
     */
    it('starts a gamespace from the preview', async () => {
      const { gamespaceApi, hub, user, settle } = await renderGamespace({
        load: new HttpErrorResponse({ status: 404 }),
        preview: apiGame({}, 30),
      });

      await user.click(screen.getByRole('button', { name: 'Start' }));
      await user.click(screen.getByRole('button', { name: 'Confirm' }));
      await settle();

      expect(gamespaceApi.register).toHaveBeenCalledExactlyOnceWith({
        resourceId: 'gs-1',
        variant: 0,
        maxAttempts: 3,
        maxMinutes: 0,
        points: 100,
        allowReset: false,
        allowPreview: false,
        startGamespace: true,
      });
      expect(hub.joinChannel).toHaveBeenCalledExactlyOnceWith('gs-1');
      expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'End' })).toHaveLength(2);
    });

    /**
     * Verifies: while Start runs the page shows a spinner, and a failed start shows its error and offers Start again.
     * Interacts with: GamespaceService.register (held open, then fails), the real ErrorDivComponent.
     * Data: a preview that has not started; register fails with a 409 whose body has a message.
     */
    it('shows a spinner while starting and the error when it fails', async () => {
      const registration = new Subject<GameState>();
      const { user, container, fixture } = await renderGamespace({
        load: new HttpErrorResponse({ status: 404 }),
        preview: apiGame({}, 30),
        api: { register: vi.fn(() => registration) },
      });

      await user.click(screen.getByRole('button', { name: 'Start' }));
      await user.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(container.querySelector('app-spinner')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();

      registration.error(new HttpErrorResponse({ status: 409, error: { message: 'Gamespace limit reached.' } }));
      fixture.detectChanges();

      expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Gamespace limit reached.');
      expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
    });

    /**
     * Verifies: a running game shows End twice, Invite, and a clock counting down the time left each second.
     * Interacts with: the 1 s refresh timer, GamespaceService.transform, ClockPipe.
     * Data: an active gamespace that ends 50 minutes from now.
     */
    it('counts down the time left in a running game', async () => {
      const { container, settle } = await renderGamespace();

      expect(screen.getAllByRole('button', { name: 'End' })).toHaveLength(2);
      expect(screen.getByRole('button', { name: 'Invite' })).toBeInTheDocument();
      expect(clocks(container)).toEqual(['00:50:00', '00:50:00']);

      await settle(61_000);

      expect(clocks(container)).toEqual(['00:48:59', '00:48:59']);
    });

    /**
     * Verifies: End (after confirming) completes the gamespace and shows Game Over without End or Invite.
     * Interacts with: the real ConfirmButtonComponent, GamespaceService.complete.
     * Data: a running gamespace; complete returns it ended.
     */
    it('ends a running game', async () => {
      const { gamespaceApi, user, settle } = await renderGamespace();

      await user.click(screen.getAllByRole('button', { name: 'End' })[0]);
      await user.click(screen.getByRole('button', { name: 'Confirm' }));
      await settle();

      expect(gamespaceApi.complete).toHaveBeenCalledExactlyOnceWith('gs-1');
      expect(screen.getAllByText('Game Over')).toHaveLength(2);
      expect(screen.queryByRole('button', { name: 'End' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Invite' })).not.toBeInTheDocument();
    });

    /**
     * Verifies: Invite creates an invitation, copies the gamespace's join URL with its code to the clipboard,
     * and shows a check icon for three seconds.
     * Interacts with: GamespaceService.invite, ConfigService.externalUrl and ClipboardService.copyToClipboard (stubbed).
     * Data: a running gamespace gs-1 (slug packet-hunt); invite returns code J0INC0DE.
     */
    it('copies an invitation link', async () => {
      const { gamespaceApi, clipboard, user, settle } = await renderGamespace();
      const invite = screen.getByRole('button', { name: 'Invite' });
      expect(invite.querySelector('[data-icon="share"]')).toBeInTheDocument();

      await user.click(invite);

      expect(gamespaceApi.invite).toHaveBeenCalledExactlyOnceWith('gs-1');
      expect(clipboard.copyToClipboard).toHaveBeenCalledExactlyOnceWith('https://topomojo.test/mojo/gs-1/packet-hunt/J0INC0DE');
      expect(invite.querySelector('[data-icon="clipboard-check"]')).toBeInTheDocument();

      await settle(3000);
      expect(invite.querySelector('[data-icon="share"]')).toBeInTheDocument();
    });

    /**
     * Verifies: a failed invitation shows its error and copies nothing.
     * Interacts with: GamespaceService.invite (fails), ClipboardService.copyToClipboard, the real ErrorDivComponent, captureUnhandledRxErrors.
     * Data: invite fails with a 403.
     */
    it('shows a failed invitation', async () => {
      const errors = captureUnhandledRxErrors();
      const failure = new HttpErrorResponse({ status: 403 });
      const { clipboard, user, settle } = await renderGamespace({ api: { invite: vi.fn(() => throwError(() => failure)) } });

      await user.click(screen.getByRole('button', { name: 'Invite' }));
      await settle();

      expect(errors).toEqual([]);
      expect(clipboard.copyToClipboard).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(failure.message);
      expect(screen.getByRole('button', { name: 'Invite' }).querySelector('[data-icon="share"]')).toBeInTheDocument();
    });

    /**
     * Verifies: a game event from the hub replaces the shown game with the event's model, transformed.
     * Interacts with: NotificationService.gameEvents (a Subject), GamespaceService.transform, the state view stub.
     * Data: the API's GAME.OVER broadcast for gs-1, with an end time.
     */
    it('shows the game from a hub game event', async () => {
      vi.spyOn(console, 'log').mockImplementation(() => {});
      const { gameEvents, stateView, fixture } = await renderGamespace();
      const ended = apiGame({ endTime: NOW.toISOString(), isActive: false });

      gameEvents.next({ action: 'GAME.OVER', actor: { id: 'user-2', name: 'Other User', color: 'blue' }, model: ended });
      fixture.detectChanges();

      expect(stateView()?.game).toMatchObject({ id: 'gs-1', isActive: false, gameOver: true });
      expect(screen.getAllByText('Game Over')).toHaveLength(2);
    });

    /**
     * Verifies: leaving the page leaves the game's hub channel.
     * Interacts with: NotificationService.leaveChannel, fixture.destroy().
     * Data: a running gamespace.
     */
    it('leaves the channel when the page closes', async () => {
      const { hub, fixture } = await renderGamespace();

      fixture.destroy();

      expect(hub.leaveChannel).toHaveBeenCalledTimes(1);
    });
  });
});
