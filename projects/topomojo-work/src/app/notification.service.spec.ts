// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import type { User } from 'oidc-client-ts';
import { ProfileService } from './api/profile.service';
import { AuthService, AuthTokenState } from './auth.service';
import { NotificationService } from './notification.service';
import { ApiStub } from './test-utils/api-stub';
import { getDefaultProviders } from './test-utils/default-test-providers';
import { FakeHubConnection, mockHubConnectionBuilder, rejectInvokes } from './test-utils/fake-hub-connection';

describe('NotificationService hub sends', () => {
  let tokenState$: BehaviorSubject<AuthTokenState>;
  let connections: FakeHubConnection[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    ({ connections } = mockHubConnectionBuilder());
    tokenState$ = new BehaviorSubject<AuthTokenState>(AuthTokenState.unknown);
    const auth = {
      tokenState$,
      oidcUser: { profile: { sub: 'me' } } as unknown as User,
    } satisfies Pick<AuthService, 'tokenState$' | 'oidcUser'>;
    const profileApi = {
      ticket: vi.fn(() => of({ ticket: 't' })),
    } satisfies ApiStub<ProfileService>;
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
});
