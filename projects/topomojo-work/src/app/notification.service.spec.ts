// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { HttpTransportType, IHttpConnectionOptions } from '@microsoft/signalr';
import type { User } from 'oidc-client-ts';
import { ProfileService } from './api/profile.service';
import { AuthService, AuthTokenState } from './auth.service';
import { ConfigService } from './config.service';
import { HubEvent, HubState, NotificationService } from './notification.service';
import { ApiStub } from './test-utils/api-stub';
import { getDefaultProviders } from './test-utils/default-test-providers';
import { FakeHubConnection, mockHubConnectionBuilder, rejectInvokes } from './test-utils/fake-hub-connection';
import { recordEmissions } from './test-utils/record-emissions';

describe('NotificationService hub sends', () => {
  let tokenState$: BehaviorSubject<AuthTokenState>;
  let connections: FakeHubConnection[];
  let hubBuilder: ReturnType<typeof mockHubConnectionBuilder>;
  let profileApi: ReturnType<typeof profileApiStub>;

  function profileApiStub() {
    return { ticket: vi.fn(() => of({ ticket: 't' })) } satisfies ApiStub<ProfileService>;
  }

  beforeEach(() => {
    // Date too: rxjs debounceTime compares scheduler.now() (Date.now) with its due time before it emits.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    hubBuilder = mockHubConnectionBuilder();
    ({ connections } = hubBuilder);
    tokenState$ = new BehaviorSubject<AuthTokenState>(AuthTokenState.unknown);
    const auth = {
      tokenState$,
      oidcUser: { profile: { sub: 'me' } } as unknown as User,
    } satisfies Pick<AuthService, 'tokenState$' | 'oidcUser'>;
    profileApi = profileApiStub();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...getDefaultProviders([
          NotificationService,
          { provide: AuthService, useValue: auth },
          { provide: ProfileService, useValue: profileApi },
        ]),
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Signs in, lets the debounced reconnect start the hub, and joins a workspace channel. */
  async function connectedService(channel: string): Promise<{ svc: NotificationService; hub: FakeHubConnection }> {
    const svc = TestBed.inject(NotificationService);
    const hub = connections[0];
    tokenState$.next(AuthTokenState.valid);
    await vi.advanceTimersByTimeAsync(250);
    await svc.joinChannel(channel);
    return { svc, hub };
  }

  /**
   * Verifies: cursor and edit sends are skipped while the hub is disconnected.
   * Interacts with: FakeHubConnection (never started).
   * Data: no token, so the service never connects.
   */
  it('does not invoke the hub while disconnected', () => {
    const svc = TestBed.inject(NotificationService);

    svc.cursorChanged([]);
    svc.edited([]);

    expect(connections[0].invoke).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a rejected CursorChanged send is caught and logged with console.error, not left unhandled.
   * Interacts with: FakeHubConnection (connected, CursorChanged rejects), console.error (spied).
   * Data: the service has joined channel ws1; one cursor change.
   */
  it('catches a rejected send', async () => {
    const { svc, hub } = await connectedService('ws1');
    const failure = new Error('Cannot send data');
    const calls = rejectInvokes(hub, failure, ['CursorChanged']);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    svc.cursorChanged([{ s: { l: 1, c: 1 } }]);
    await vi.advanceTimersByTimeAsync(0);

    expect(calls).toEqual([['CursorChanged', 'ws1', [{ s: { l: 1, c: 1 } }]]]);
    expect(error.mock.calls).toEqual([[failure]]);
  });

  /** The presence payload AppHub sends (BroadcastEvent: the sender's sub and name, and the action). */
  function presence(action: string, id: string, name: string): HubEvent {
    return { action, actor: { id, name } } as HubEvent;
  }

  /** Signs in and lets the debounced token handler start the hub, without joining a channel. */
  async function signedIn(): Promise<{ svc: NotificationService; hub: FakeHubConnection; states: HubState[] }> {
    const svc = TestBed.inject(NotificationService);
    const states = recordEmissions(svc.state$);
    tokenState$.next(AuthTokenState.valid);
    await vi.advanceTimersByTimeAsync(250);
    return { svc, hub: connections[0], states };
  }

  describe('connection', () => {
    /**
     * Verifies: the hub connection targets <apphost>hub over WebSockets without negotiation, with the
     * retry delays and an access token from the profile ticket.
     * Interacts with: HubConnectionBuilder (mocked), the real ConfigService's apphost, ProfileService.ticket.
     * Data: the build-time apphost; the ticket 't'.
     */
    it('connects to the app hub with a profile ticket', async () => {
      TestBed.inject(NotificationService);

      expect(connections).toHaveLength(1);
      const [url, options] = hubBuilder.withUrl.mock.calls[0] as unknown as [string, IHttpConnectionOptions];
      expect(url).toBe(`${TestBed.inject(ConfigService).apphost}hub`);
      expect(options.transport).toBe(HttpTransportType.WebSockets);
      expect(options.skipNegotiation).toBe(true);
      expect(await options.accessTokenFactory!()).toBe('t');
      expect(profileApi.ticket).toHaveBeenCalledTimes(1);
      expect(hubBuilder.retryPolicy()).toEqual([1000, 2000, 3000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000]);
    });

    /**
     * Verifies: a valid token starts the hub only after the 250 ms debounce, and records the user's id.
     * Interacts with: AuthService.tokenState$ (stubbed), FakeHubConnection.start, state$.
     * Data: the token turns valid; 249 ms, then 1 ms more.
     */
    it('starts the hub 250 ms after the token turns valid', async () => {
      const svc = TestBed.inject(NotificationService);
      const states = recordEmissions(svc.state$);

      tokenState$.next(AuthTokenState.valid);
      await vi.advanceTimersByTimeAsync(249);
      expect(connections[0].start).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(connections[0].start).toHaveBeenCalledTimes(1);
      expect(svc.me).toBe('me');
      expect(states).toEqual([
        { id: '', initialized: false, connected: false, joined: false, actors: [] },
        { id: '', initialized: true, connected: true, joined: false, actors: [] },
      ]);
    });

    /**
     * Verifies: token changes inside the debounce window collapse, and a repeated state is ignored.
     * Interacts with: AuthService.tokenState$, FakeHubConnection.start.
     * Data: valid, invalid, valid within 250 ms; then valid again.
     */
    it('starts the hub once for a burst of token changes', async () => {
      TestBed.inject(NotificationService);

      tokenState$.next(AuthTokenState.valid);
      tokenState$.next(AuthTokenState.invalid);
      tokenState$.next(AuthTokenState.valid);
      await vi.advanceTimersByTimeAsync(250);
      tokenState$.next(AuthTokenState.valid);
      await vi.advanceTimersByTimeAsync(250);

      expect(connections[0].start).toHaveBeenCalledTimes(1);
      expect(connections[0].stop).not.toHaveBeenCalled();
    });

    /**
     * Verifies: a renewed token (valid again after expiring) stops and restarts the hub.
     * Interacts with: AuthService.tokenState$, FakeHubConnection start/stop.
     * Data: valid, expiring, valid, each after the debounce.
     */
    it('restarts the hub when the token is renewed', async () => {
      const { hub } = await signedIn();

      tokenState$.next(AuthTokenState.expiring);
      await vi.advanceTimersByTimeAsync(250);
      expect(hub.stop).not.toHaveBeenCalled();

      tokenState$.next(AuthTokenState.valid);
      await vi.advanceTimersByTimeAsync(250);

      expect(hub.stop).toHaveBeenCalledTimes(1);
      expect(hub.start).toHaveBeenCalledTimes(2);
    });

    /**
     * Verifies: an invalid or expired token stops a connected hub and reports it disconnected.
     * Interacts with: AuthService.tokenState$, FakeHubConnection.stop, state$.
     * Data: a connected hub, then the token turns invalid (and, separately, expired).
     */
    it.each([AuthTokenState.invalid, AuthTokenState.expired])('stops the hub when the token is %s', async (state) => {
      const { hub, states } = await signedIn();

      tokenState$.next(state);
      await vi.advanceTimersByTimeAsync(250);

      expect(hub.stop).toHaveBeenCalledTimes(1);
      expect(states.at(-1)).toEqual({ id: '', initialized: true, connected: false, joined: false, actors: [] });
    });

    /**
     * Verifies: a failed start is retried after 5 seconds.
     * Interacts with: FakeHubConnection.start (rejects once), fake timers.
     * Data: the first start fails, the second succeeds.
     */
    it('retries a failed start after 5 seconds', async () => {
      connections.length = 0;
      hubBuilder = mockHubConnectionBuilder({
        onBuild: (c) => c.start.mockImplementationOnce(() => Promise.reject(new Error('refused'))),
      });
      ({ connections } = hubBuilder);
      const { hub, states } = await signedIn();
      expect(hub.start).toHaveBeenCalledTimes(1);
      expect(states.at(-1)?.connected).toBe(false);

      await vi.advanceTimersByTimeAsync(4999);
      expect(hub.start).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(hub.start).toHaveBeenCalledTimes(2);
      expect(states.at(-1)?.connected).toBe(true);
    });

    /**
     * Verifies: closing or reconnecting reports the hub disconnected and clears the channel's actors.
     * Interacts with: FakeHubConnection onclose/onreconnecting callbacks, state$.
     * Data: joined ws1 with one actor present; then the connection reconnects (and, separately, closes).
     */
    it.each(['reconnecting', 'close'] as const)('reports the hub disconnected on %s', async (event) => {
      const { svc, hub } = await connectedService('ws1');
      const states = recordEmissions(svc.state$);
      hub.trigger('presenceEvent', presence('PRESENCE.ARRIVED', 'u2', 'Ann'));

      (event === 'close' ? hub.closeCallbacks : hub.reconnectingCallbacks).forEach((cb) => cb());

      expect(states.at(-1)).toEqual({ id: 'ws1', initialized: true, connected: false, joined: false, actors: [] });
    });

    /**
     * Verifies: after an automatic reconnect the service rejoins the channel it was in.
     * Interacts with: FakeHubConnection onreconnected, invoke (Leave, Listen), state$.
     * Data: joined ws1, a reconnect cycle.
     */
    it('rejoins the channel after a reconnect', async () => {
      const { svc, hub } = await connectedService('ws1');
      const states = recordEmissions(svc.state$);
      hub.reconnectingCallbacks.forEach((cb) => cb());
      hub.invoke.mockClear();

      hub.reconnect();
      await vi.advanceTimersByTimeAsync(0);

      expect(hub.invoke.mock.calls).toEqual([
        ['Leave', 'ws1'],
        ['Listen', 'ws1'],
      ]);
      expect(states.at(-1)).toEqual({ id: 'ws1', initialized: true, connected: true, joined: true, actors: [] });
    });
  });

  describe('channels', () => {
    /**
     * Verifies: joining a channel listens to it and reports it joined.
     * Interacts with: FakeHubConnection.invoke (Listen), state$.
     * Data: a connected hub; join ws1.
     */
    it('listens to the channel it joins', async () => {
      const { svc, hub, states } = await signedIn();

      await svc.joinChannel('ws1');

      expect(hub.invoke.mock.calls).toEqual([['Listen', 'ws1']]);
      expect(states.at(-1)).toEqual({ id: 'ws1', initialized: true, connected: true, joined: true, actors: [] });
    });

    /**
     * Verifies: joining another channel leaves the current one first and drops its actors.
     * Interacts with: FakeHubConnection.invoke (Leave, Listen), state$.
     * Data: joined ws1 with one actor present; then join ws2.
     */
    it('leaves the current channel before joining another', async () => {
      const { svc, hub } = await connectedService('ws1');
      hub.trigger('presenceEvent', presence('PRESENCE.ARRIVED', 'u2', 'Ann'));
      hub.invoke.mockClear();

      await svc.joinChannel('ws2');

      expect(hub.invoke.mock.calls).toEqual([
        ['Leave', 'ws1'],
        ['Listen', 'ws2'],
      ]);
      expect(svc.state$.value).toEqual({ id: 'ws2', initialized: true, connected: true, joined: true, actors: [] });
    });

    /**
     * Verifies: leaveChannel leaves the joined channel and resets the channel state; with no channel it does nothing.
     * Interacts with: FakeHubConnection.invoke (Leave), state$.
     * Data: joined ws1; leave twice.
     */
    it('leaves the joined channel', async () => {
      const { svc, hub } = await connectedService('ws1');
      hub.invoke.mockClear();

      await svc.leaveChannel();
      await svc.leaveChannel();

      expect(hub.invoke.mock.calls).toEqual([['Leave', 'ws1']]);
      expect(svc.state$.value).toEqual({ id: '', initialized: true, connected: true, joined: false, actors: [] });
    });

    /**
     * Verifies: joining an empty channel id only leaves the current channel.
     * Interacts with: FakeHubConnection.invoke (Leave).
     * Data: joined ws1; join ''.
     */
    it('only leaves when joining an empty channel id', async () => {
      const { svc, hub } = await connectedService('ws1');
      hub.invoke.mockClear();

      await svc.joinChannel('');

      expect(hub.invoke.mock.calls).toEqual([['Leave', 'ws1']]);
      expect(svc.state$.value.joined).toBe(false);
    });

    /**
     * Verifies: a join requested before the hub is up is retried every second until it is connected.
     * Interacts with: FakeHubConnection.invoke (Listen), fake timers.
     * Data: join ws1 with no token; the token turns valid 1.5 s later.
     */
    it('retries a join until the hub is connected', async () => {
      const svc = TestBed.inject(NotificationService);
      const hub = connections[0];

      await svc.joinChannel('ws1');
      await vi.advanceTimersByTimeAsync(1000);
      expect(hub.invoke).not.toHaveBeenCalled();

      tokenState$.next(AuthTokenState.valid);
      await vi.advanceTimersByTimeAsync(1000);

      expect(hub.invoke.mock.calls).toEqual([['Listen', 'ws1']]);
      expect(svc.state$.value.joined).toBe(true);
    });

    /**
     * Verifies: a refused Listen (the hub throws ActionForbidden) is logged and the channel is not joined.
     * Interacts with: FakeHubConnection.invoke (Listen rejects), console.log (spied).
     * Data: a connected hub; join ws9, which the hub refuses.
     */
    it('logs a refused join and stays out of the channel', async () => {
      const { svc, hub } = await signedIn();
      const refusal = new Error('ActionForbidden');
      hub.invoke.mockImplementation(() => Promise.reject(refusal));
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});

      await svc.joinChannel('ws9');

      expect(log.mock.calls).toEqual([[refusal]]);
      expect(svc.state$.value).toEqual({ id: '', initialized: true, connected: true, joined: false, actors: [] });
    });

    /**
     * Verifies: edits and cursor moves are sent to the joined channel.
     * Interacts with: FakeHubConnection.invoke (Edited, CursorChanged).
     * Data: joined ws1; one edit and one cursor change.
     */
    it('sends edits and cursor moves to the joined channel', async () => {
      const { svc, hub } = await connectedService('ws1');
      hub.invoke.mockClear();

      svc.edited([{ range: { startLineNumber: 1 }, text: 'x' }]);
      svc.cursorChanged([{ s: { l: 2, c: 3 } }]);

      expect(hub.invoke.mock.calls).toEqual([
        ['Edited', 'ws1', [{ range: { startLineNumber: 1 }, text: 'x' }]],
        ['CursorChanged', 'ws1', [{ s: { l: 2, c: 3 } }]],
      ]);
    });
  });

  // AppHub sends PresenceEvent and DocumentEvent; the SignalR client matches method names case-insensitively,
  // so the fake is triggered with the names the service registers.
  describe('presence', () => {
    /**
     * Verifies: an arrival adds the actor online with the first color, greets the channel, and is re-published.
     * Interacts with: FakeHubConnection (presenceEvent, invoke Greet), state$, presenceEvents.
     * Data: joined ws1; Ann (u2) arrives.
     */
    it('adds an arriving actor and greets the channel', async () => {
      const { svc, hub } = await connectedService('ws1');
      const events = recordEmissions(svc.presenceEvents);
      hub.invoke.mockClear();

      hub.trigger('presenceEvent', presence('PRESENCE.ARRIVED', 'u2', 'Ann'));

      expect(hub.invoke.mock.calls).toEqual([['Greet', 'ws1']]);
      expect(svc.state$.value.actors).toEqual([{ id: 'u2', name: 'Ann', online: true, color: 'success' }]);
      // presenceEvents emits before the actor is marked online and colored.
      expect(events).toEqual([{ action: 'PRESENCE.ARRIVED', actor: { id: 'u2', name: 'Ann' } }]);
    });

    /**
     * Verifies: a greeting adds the actor online without greeting back; each new actor takes the next color, wrapping after five.
     * Interacts with: FakeHubConnection (presenceEvent), invoke, state$.
     * Data: joined ws1; six actors greet.
     */
    it('colors each new actor in turn and does not answer a greeting', async () => {
      const { svc, hub } = await connectedService('ws1');
      hub.invoke.mockClear();

      for (const n of [1, 2, 3, 4, 5, 6]) {
        hub.trigger('presenceEvent', presence('PRESENCE.GREETED', `u${n}`, `User ${n}`));
      }

      expect(hub.invoke).not.toHaveBeenCalled();
      expect(svc.state$.value.actors.map((a) => [a.id, a.online, a.color])).toEqual([
        ['u1', true, 'success'],
        ['u2', true, 'secondary'],
        ['u3', true, 'info'],
        ['u4', true, 'warning'],
        ['u5', true, 'primary'],
        ['u6', true, 'success'],
      ]);
    });

    /**
     * Verifies: a known actor's departure marks them offline and keeps their color; a later arrival marks them online again.
     * Interacts with: FakeHubConnection (presenceEvent), state$.
     * Data: joined ws1; Ann and Bo arrive, Ann departs, Ann arrives again.
     */
    it('marks a departed actor offline and back online when they return', async () => {
      const { svc, hub } = await connectedService('ws1');
      hub.trigger('presenceEvent', presence('PRESENCE.ARRIVED', 'u2', 'Ann'));
      hub.trigger('presenceEvent', presence('PRESENCE.ARRIVED', 'u3', 'Bo'));

      hub.trigger('presenceEvent', presence('PRESENCE.DEPARTED', 'u2', 'Ann'));
      expect(svc.state$.value.actors).toEqual([
        { id: 'u2', name: 'Ann', online: false, color: 'success' },
        { id: 'u3', name: 'Bo', online: true, color: 'secondary' },
      ]);

      hub.trigger('presenceEvent', presence('PRESENCE.ARRIVED', 'u2', 'Ann'));
      expect(svc.state$.value.actors.map((a) => a.online)).toEqual([true, true]);
    });

    /**
     * Verifies: DOCUMENT.UPDATED marks the sending actor as editing and DOCUMENT.IDLE clears it, each re-published.
     * Interacts with: FakeHubConnection (DocumentEvent), state$, documentEvents.
     * Data: joined ws1, Ann present; Ann's edit (the edits as model), then an idle event.
     */
    it('flags an actor as editing while their edits arrive', async () => {
      const { svc, hub } = await connectedService('ws1');
      hub.trigger('presenceEvent', presence('PRESENCE.ARRIVED', 'u2', 'Ann'));
      const states = recordEmissions(svc.state$);
      const events = recordEmissions(svc.documentEvents);
      const edits = [{ range: { startLineNumber: 1 }, text: 'x' }];

      hub.trigger('DocumentEvent', { action: 'DOCUMENT.UPDATED', actor: { id: 'u2', name: 'Ann' }, model: edits });
      hub.trigger('DocumentEvent', { action: 'DOCUMENT.UPDATED', actor: { id: 'u2', name: 'Ann' }, model: edits });
      expect(svc.state$.value.actors[0].editing).toBe(true);
      // The API does not send DOCUMENT.IDLE today (AppHub.cs); the service handles it.
      hub.trigger('DocumentEvent', { action: 'DOCUMENT.IDLE', actor: { id: 'u2', name: 'Ann' } });

      expect(svc.state$.value.actors[0].editing).toBe(false);
      // One state post per change of the flag: the second update changes nothing.
      expect(states.map((s) => s.actors[0].editing)).toEqual([undefined, true, false]);
      expect(events.map((e) => e.action)).toEqual(['DOCUMENT.UPDATED', 'DOCUMENT.UPDATED', 'DOCUMENT.IDLE']);
      expect(events[0].model).toEqual(edits);
    });

    /**
     * Verifies: an edit from an actor not in the channel list is passed on without adding them to the actors.
     * Interacts with: FakeHubConnection (DocumentEvent), state$, documentEvents.
     * Data: joined ws1 with nobody present; an edit from u9.
     */
    it('passes on an edit from an unknown actor without adding them', async () => {
      const { svc, hub } = await connectedService('ws1');
      const states = recordEmissions(svc.state$);
      const events = recordEmissions(svc.documentEvents);

      hub.trigger('DocumentEvent', { action: 'DOCUMENT.UPDATED', actor: { id: 'u9', name: 'Zed' }, model: [] });

      expect(states.map((st) => st.actors)).toEqual([[], []]);
      expect(events).toHaveLength(1);
    });

    /**
     * Verifies: a cursor event carries the channel's actor (with its color), or the sender as sent when unknown.
     * Interacts with: FakeHubConnection (DocumentEvent), documentEvents.
     * Data: joined ws1, Ann present; cursor positions from Ann, then from unknown u9.
     */
    it('attaches the known actor to a cursor event', async () => {
      const { svc, hub } = await connectedService('ws1');
      hub.trigger('presenceEvent', presence('PRESENCE.ARRIVED', 'u2', 'Ann'));
      const events: HubEvent[] = [];
      svc.documentEvents.subscribe((e) => events.push(e));
      const positions = [{ s: { l: 4, c: 1 } }];

      hub.trigger('DocumentEvent', { action: 'DOCUMENT.CURSOR', actor: { id: 'u2', name: 'Ann' }, model: positions });
      hub.trigger('DocumentEvent', { action: 'DOCUMENT.CURSOR', actor: { id: 'u9', name: 'Zed' }, model: positions });

      expect(events[0].actor).toBe(svc.state$.value.actors[0]);
      expect(events[0].actor.color).toBe('success');
      expect(events[0].model).toEqual(positions);
      expect(events[1].actor).toEqual({ id: 'u9', name: 'Zed' });
    });
  });

  describe('events', () => {
    /**
     * Verifies: each hub event is re-published unchanged on its own subject.
     * Interacts with: FakeHubConnection (each registered event), the service's event subjects.
     * Data: the BroadcastEvent the API sends for each (actor, action, model).
     */
    it.each([
      ['topoEvent', 'topoEvents', 'TOPO.UPDATED', { id: 'ws1', name: 'Lab' }],
      ['vmEvent', 'vmEvents', 'VM.DEPLOY', { id: 'vm1', name: 'kali', isRunning: true }],
      ['templateEvent', 'templateEvents', 'TEMPLATE.UPDATED', { id: 't1', workspaceId: 'ws1' }],
      ['globalEvent', 'globalEvents', 'GLOBAL.ANNOUNCE', 'Maintenance at noon'],
      ['dispatchEvent', 'dispatchEvents', 'DISPATCH.CREATED', { id: 'd1', trigger: 'ls', targetGroup: 'g1' }],
      ['gameEvent', 'gameEvents', 'GAME.OVER', { id: 'g1', name: 'Lab' }],
    ] as const)('re-publishes %s on %s', async (hubEvent, subject, action, model) => {
      const svc = TestBed.inject(NotificationService);
      const seen = recordEmissions(svc[subject]);
      const event = { action, actor: { id: 'u2', name: 'Ann' }, model };

      connections[0].trigger(hubEvent, event);

      expect(seen).toEqual([event]);
    });
  });
});
