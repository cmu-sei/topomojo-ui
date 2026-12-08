// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, Input } from '@angular/core';
import { By } from '@angular/platform-browser';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, of, Subject, throwError } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { GamespaceService } from '../api/gamespace.service';
import { Gamespace, GamespaceRegistration, GameState, Workspace } from '../api/gen/models';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { captureUnhandledRxErrors, flush } from '../test-utils/unhandled-rx-errors';
import { ClockPipe } from '../utility/clock.pipe';
import { ConfirmButtonComponent } from '../utility/confirm-button/confirm-button.component';
import { SpinnerComponent } from '../utility/spinner/spinner.component';
import { WorkspacePlayerComponent } from './workspace-player.component';

@Component({ selector: 'app-error-div', template: '', standalone: false })
class ErrorDivStubComponent {
  @Input() errors: unknown[] = [];
}

@Component({ selector: 'app-gamespace-state', template: '', standalone: false })
class GamespaceStateStubComponent {
  @Input() game!: GameState;
}

const NOW = new Date('2026-12-08T12:00:00Z');
const UNSET = '0001-01-01T00:00:00Z';

function summary(id = 'ws-1'): Workspace {
  return { id, name: 'Web Exploits Lab', description: '', tags: '', author: '', audience: '', templateScope: '' } as Workspace;
}

// What the API sends before GamespaceService.transform adds the session window.
function state(overrides: Partial<Record<keyof GameState, unknown>>): GameState {
  return {
    id: '',
    name: 'Web Exploits Lab',
    startTime: UNSET,
    endTime: UNSET,
    expirationTime: UNSET,
    vms: [],
    players: [],
    ...overrides,
  } as unknown as GameState;
}

const preview = () => state({ id: '' });
const active = (id = 'gs-1') =>
  state({ id, startTime: '2026-12-08T11:00:00Z', expirationTime: '2026-12-08T13:00:00Z' });

describe('WorkspacePlayerComponent', () => {
  // The player ticks every second and loads through rxjs's asyncScheduler (setInterval, Date).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  interface RenderOptions {
    load?: (id: string) => Observable<GameState>;
    preview?: (id: string) => Observable<GameState>;
    register?: (model: GamespaceRegistration) => Observable<GameState>;
    delete?: (id: string) => Observable<unknown>;
  }

  async function renderPlayer(options: RenderOptions = {}) {
    const gamespaceApi = {
      load: vi.fn(options.load ?? ((_id: string) => throwError(() => ({ status: 404 })))),
      preview: vi.fn(options.preview ?? ((_id: string) => of(GamespaceService.prototype.transform(preview()) as GameState))),
      // The real session-window logic, which the player calls every second.
      transform: vi.fn((s: GameState | Gamespace) => GamespaceService.prototype.transform(s)),
      register: vi.fn(options.register ?? ((_m: GamespaceRegistration) => of(GamespaceService.prototype.transform(active()) as GameState))),
      delete: vi.fn(options.delete ?? ((_id: string) => of(null))),
    } satisfies ApiStub<GamespaceService>;
    const result = await renderComponent(WorkspacePlayerComponent, {
      imports: [FontAwesomeModule, TooltipModule],
      declarations: [ConfirmButtonComponent, SpinnerComponent, ClockPipe, ErrorDivStubComponent, GamespaceStateStubComponent],
      providers: [{ provide: GamespaceService, useValue: gamespaceApi }],
      componentInputs: { summary: summary() },
    });
    const tick = async (ms = 0) => {
      await vi.advanceTimersByTimeAsync(ms);
      result.fixture.detectChanges();
    };
    await tick();
    const stub = <T>(type: new (...args: never[]) => T) =>
      result.fixture.debugElement.query(By.directive(type))?.componentInstance as T;
    return { ...result, gamespaceApi, tick, stub };
  }

  const transformed = (s: GameState) => GamespaceService.prototype.transform(s) as GameState;

  /**
   * Verifies: with no gamespace yet, the workspace preview shows the session options at their defaults
   * and a Start button, and is passed to the state view.
   * Interacts with: GamespaceService.load (404) and preview, app-gamespace-state (stub).
   * Data: workspace ws-1; no gamespace.
   */
  it('offers to start a session from the preview', async () => {
    const { gamespaceApi, stub } = await renderPlayer();

    expect(gamespaceApi.load).toHaveBeenCalledWith('ws-1');
    expect(gamespaceApi.preview).toHaveBeenCalledWith('ws-1');
    expect(screen.getByLabelText('Variant')).toHaveValue(0);
    expect(screen.getByLabelText('Max Attempts')).toHaveValue(3);
    expect(screen.getByLabelText('Max Minutes')).toHaveValue(60);
    expect(screen.getByLabelText('Points')).toHaveValue(100);
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
    expect(stub(GamespaceStateStubComponent).game.name).toBe('Web Exploits Lab');
  });

  /**
   * Verifies: Start, once confirmed, registers a gamespace for the workspace with the edited options and
   * then shows the running session.
   * Interacts with: the option inputs, the real ConfirmButtonComponent, GamespaceService.register.
   * Data: variant 2 and 30 minutes entered; register returns an active gamespace.
   */
  it('starts a session with the chosen options', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { gamespaceApi, stub } = await renderPlayer();

    await user.clear(screen.getByLabelText('Variant'));
    await user.type(screen.getByLabelText('Variant'), '2');
    await user.clear(screen.getByLabelText('Max Minutes'));
    await user.type(screen.getByLabelText('Max Minutes'), '30');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(gamespaceApi.register).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(gamespaceApi.register).toHaveBeenCalledExactlyOnceWith({
      resourceId: 'ws-1',
      variant: 2,
      maxAttempts: 3,
      maxMinutes: 30,
      points: 100,
      allowReset: true,
      allowPreview: false,
      startGamespace: true,
    });
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();
    expect(stub(GamespaceStateStubComponent).game.id).toBe('gs-1');
  });

  /**
   * Verifies: while the registration is pending only the spinner shows, and a failed registration goes to
   * the error list and brings Start back.
   * Interacts with: GamespaceService.register (pending, then errors), app-error-div (stub).
   * Data: register held back, then failing with GamespaceLimitReached.
   */
  it('shows a spinner while starting and the error when the start fails', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const response = new Subject<GameState>();
    const { container, stub, fixture } = await renderPlayer({ register: () => response });

    await user.click(screen.getByRole('button', { name: 'Start' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(container.querySelector('app-spinner')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();

    const failure = { error: { message: 'GamespaceLimitReached' } };
    response.error(failure);
    fixture.detectChanges();

    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(stub(ErrorDivStubComponent).errors).toEqual([failure]);
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
  });

  /**
   * Verifies: a running gamespace shows Reset and a countdown that ticks every second.
   * Interacts with: GamespaceService.load and transform, the 1 s timer, the real ClockPipe.
   * Data: a gamespace that expires one hour from now.
   */
  it('shows the running session with a ticking countdown', async () => {
    const { gamespaceApi, tick, container } = await renderPlayer({ load: () => of(transformed(active())) });

    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Variant')).not.toBeInTheDocument();
    expect(container.querySelector('.clock')).toHaveTextContent('01:00:00');

    await tick(1000);
    expect(gamespaceApi.transform).toHaveBeenCalled();
    expect(container.querySelector('.clock')).toHaveTextContent('00:59:59');
  });

  /**
   * Verifies: a gamespace that has ended offers a new start.
   * Interacts with: GamespaceService.load and transform.
   * Data: a gamespace with an end time set.
   */
  it('offers a new start once the gamespace has ended', async () => {
    await renderPlayer({
      load: () => of(transformed(state({ ...active(), endTime: '2026-12-08T11:30:00Z' }))),
    });

    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: Reset, once confirmed, deletes the gamespace and reloads the workspace's state.
   * Interacts with: the real ConfirmButtonComponent, GamespaceService.delete, load and preview.
   * Data: a running gamespace gs-1; after the delete, no gamespace.
   */
  it('resets the gamespace and reloads', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    let current = transformed(active());
    const { gamespaceApi, tick } = await renderPlayer({
      load: () => (current.id ? of(current) : throwError(() => ({ status: 404 }))),
      delete: () => {
        current = preview();
        return of(null);
      },
    });

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await tick();

    expect(gamespaceApi.delete).toHaveBeenCalledExactlyOnceWith('gs-1');
    expect(gamespaceApi.load).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
  });

  /**
   * Verifies: a failed reset lets the error escape without a message and leaves the session as it was
   * (current behavior).
   * Interacts with: GamespaceService.delete (errors), captureUnhandledRxErrors.
   * Data: a running gamespace; delete fails with a 500.
   */
  it('shows nothing when a reset fails (current behavior)', async () => {
    const errors = captureUnhandledRxErrors();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const failure = new Error('500');
    const { stub, container } = await renderPlayer({
      load: () => of(transformed(active())),
      delete: () => throwError(() => failure),
    });

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await flush();

    // Current behavior; see the defects list.
    expect(errors).toEqual([failure]);
    expect(stub(ErrorDivStubComponent).errors).toEqual([]);
    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
  });

  /**
   * Verifies: a new workspace input loads that workspace's gamespace.
   * Interacts with: the summary input (setInput), GamespaceService.load and preview.
   * Data: ws-1, then ws-2.
   */
  it('loads the new workspace when the summary changes', async () => {
    const { gamespaceApi, fixture, tick } = await renderPlayer();

    fixture.componentRef.setInput('summary', summary('ws-2'));
    fixture.detectChanges();
    await tick();

    expect(gamespaceApi.load).toHaveBeenLastCalledWith('ws-2');
    expect(gamespaceApi.preview).toHaveBeenLastCalledWith('ws-2');
  });
});
