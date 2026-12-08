// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen } from '@testing-library/angular';
import { BehaviorSubject } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { HubState, NotificationService } from '../notification.service';
import { renderComponent } from '../test-utils/render-component';
import { PresenceBarComponent } from './presence-bar.component';

describe('PresenceBarComponent', () => {
  // The component debounces the hub state by 500 ms (rxjs asyncScheduler: setInterval and Date.now).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function hubState(overrides: Partial<HubState> = {}): HubState {
    return { id: 'ws-1', initialized: true, connected: true, joined: true, actors: [], ...overrides };
  }

  async function renderBar(initial: HubState) {
    const hub = { state$: new BehaviorSubject<HubState>(initial) } satisfies Pick<NotificationService, 'state$'>;
    const result = await renderComponent(PresenceBarComponent, {
      imports: [FontAwesomeModule],
      providers: [{ provide: NotificationService, useValue: hub }],
    });
    const settle = async () => {
      await vi.advanceTimersByTimeAsync(500);
      result.fixture.detectChanges();
    };
    return { ...result, hub, settle };
  }

  /**
   * Verifies: nothing shows until the hub state has been stable for the 500 ms debounce.
   * Interacts with: NotificationService.state$ (stub BehaviorSubject).
   * Data: a joined state with one actor; the clock advanced 499 ms, then 1 ms more.
   */
  it('waits for the debounce before showing the hub state', async () => {
    const { fixture } = await renderBar(hubState({ actors: [{ id: 'u1', name: 'Ada', online: true, color: 'info' }] }));

    await vi.advanceTimersByTimeAsync(499);
    fixture.detectChanges();
    expect(screen.queryByText('Ada')).not.toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(1);
    fixture.detectChanges();
    expect(screen.getByText('Ada')).toBeInTheDocument();
  });

  /**
   * Verifies: each actor shows by name (or 'anonymous') in its color, offline actors are dimmed, and a
   * typing actor gets the keyboard icon instead of the user icon.
   * Interacts with: NotificationService.state$.
   * Data: an online typing actor, an offline nameless actor.
   */
  it('lists the actors with their color, online state and typing icon', async () => {
    const { settle } = await renderBar(
      hubState({
        actors: [
          { id: 'u1', name: 'Ada', online: true, typing: true, color: 'warning' },
          { id: 'u2', name: '', online: false, color: 'success' },
        ],
      }),
    );
    await settle();

    const ada = screen.getByText('Ada').parentElement!;
    expect(ada).toHaveClass('pop-warning');
    expect(ada).not.toHaveClass('pop-dark');
    expect(ada.querySelector('svg')).toHaveAttribute('data-icon', 'keyboard');

    const anonymous = screen.getByText('anonymous').parentElement!;
    expect(anonymous).toHaveClass('pop-success', 'pop-dark');
    expect(anonymous.querySelector('svg')).toHaveAttribute('data-icon', 'user');
  });

  /**
   * Verifies: a joined channel shows 'connected' and not 'disconnected'.
   * Interacts with: NotificationService.state$.
   * Data: joined true, no actors.
   */
  it('shows connected when the channel is joined', async () => {
    const { settle } = await renderBar(hubState({ joined: true }));
    await settle();

    expect(screen.getByText('connected')).toBeInTheDocument();
    expect(screen.queryByText('disconnected')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a channel not joined shows 'disconnected' and not 'connected'.
   * Interacts with: NotificationService.state$.
   * Data: joined false, no actors.
   */
  it('shows disconnected when the channel is not joined', async () => {
    const { settle } = await renderBar(hubState({ joined: false }));
    await settle();

    expect(screen.getByText('disconnected')).toBeInTheDocument();
    expect(screen.queryByText('connected')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a new hub state (an actor arrives, the connection drops) replaces the shown one after the
   * debounce, without any user action.
   * Interacts with: NotificationService.state$ (next).
   * Data: joined with no actors, then not joined with actor Grace.
   */
  it('follows live hub state updates', async () => {
    const { hub, settle } = await renderBar(hubState({ joined: true }));
    await settle();
    expect(screen.getByText('connected')).toBeInTheDocument();

    hub.state$.next(hubState({ joined: false, actors: [{ id: 'u3', name: 'Grace', online: true, color: 'info' }] }));
    await settle();

    expect(screen.getByText('Grace')).toBeInTheDocument();
    expect(screen.getByText('disconnected')).toBeInTheDocument();
    expect(screen.queryByText('connected')).not.toBeInTheDocument();
  });
});
