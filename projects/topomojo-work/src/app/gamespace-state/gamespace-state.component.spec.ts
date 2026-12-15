// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { Component, CUSTOM_ELEMENTS_SCHEMA, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { By } from '@angular/platform-browser';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { MarkdownModule } from 'ngx-markdown';
import { AlertModule } from 'ngx-bootstrap/alert';
import { BehaviorSubject, Observable, of, Subject, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { renderComponent } from '../test-utils/render-component';
import { apiUser, signedInUserProviders } from '../test-utils/signed-in-user';
import { ApiStub, endpointStub } from '../test-utils/api-stub';
import { captureUnhandledRxErrors, flush } from '../test-utils/unhandled-rx-errors';
import { ApiUser, GameState, TimeWindow, Vm, VmState } from '../api/gen/models';
import { GamespaceService } from '../api/gamespace.service';
import { VmService } from '../api/vm.service';
import { ConfigService } from '../config.service';
import { UserService } from '../user.service';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { ConfirmButtonComponent } from '../utility/confirm-button/confirm-button.component';
import { ErrorDivComponent } from '../utility/error-div/error-div.component';
import { SpinnerComponent } from '../utility/spinner/spinner.component';
import { GamespaceStateComponent } from './gamespace-state.component';

@Component({ selector: 'app-gamespace-quiz', template: '', standalone: false })
class GamespaceQuizStub {
  @Input() state!: GameState;
}

function vmState(name: string): VmState {
  return { id: `vm-${name}`, name: `${name}#gs-1`, isolationId: 'gs-1', isRunning: true };
}

function gameState(overrides: Partial<GameState> = {}): GameState {
  const start = new Date(Date.now() - 60_000);
  const end = new Date(Date.now() + 3_600_000);
  return {
    id: 'gs-1',
    name: 'Packet Hunt',
    slug: 'packet-hunt',
    audience: '',
    managerId: 'user-1',
    managerName: 'Test User',
    markdown: '# Welcome to Packet Hunt',
    whenCreated: start,
    startTime: start,
    endTime: new Date('0001-01-01T00:00:00Z'),
    expirationTime: end,
    isActive: true,
    players: [],
    vms: [vmState('kali'), vmState('win10')],
    session: new TimeWindow(start, end),
    gameOver: false,
    ...overrides,
  };
}

const endedGame = (): GameState => gameState({ isActive: false, vms: [] });

describe('GamespaceStateComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only), a UserService with no user.
   * Data: the game input and the markdown module the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(GamespaceStateComponent, {
      imports: [MarkdownModule.forRoot()],
      providers: [{ provide: UserService, useValue: { user$: new BehaviorSubject<ApiUser | null>(null) } satisfies Pick<UserService, 'user$'> }],
      componentInputs: { game: gameState() },
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(GamespaceStateComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  async function renderState(options: {
    game?: GameState;
    user?: ApiUser;
    orphans?: Vm[];
    gamespaceApi?: ApiStub<GamespaceService>;
  } = {}) {
    const session = signedInUserProviders(options.user ?? apiUser());
    const vmApi = { list: vi.fn((_filter: string): Observable<Vm[]> => of(options.orphans ?? [])) } satisfies ApiStub<VmService>;
    const gamespaceApi = {
      start: vi.fn((_id: string): Observable<GameState> => of(gameState())),
      stop: vi.fn((_id: string): Observable<GameState> => of(gameState({ vms: [] }))),
      ...options.gamespaceApi,
    } satisfies ApiStub<GamespaceService>;
    const config = { openConsole: vi.fn() } satisfies Pick<ConfigService, 'openConsole'>;
    const result = await renderComponent(GamespaceStateComponent, {
      declarations: [GamespaceQuizStub, ConfirmButtonComponent, SpinnerComponent, ErrorDivComponent, CamelspacePipe],
      imports: [CommonModule, FontAwesomeModule, MarkdownModule.forRoot(), AlertModule],
      providers: [
        ...session.providers,
        { provide: VmService, useValue: vmApi },
        { provide: GamespaceService, useValue: gamespaceApi },
        { provide: ConfigService, useValue: config },
      ],
      componentInputs: { game: options.game ?? gameState() },
    });
    session.signIn();
    result.fixture.detectChanges();
    await result.fixture.whenStable();
    const quiz = () => result.fixture.debugElement.query(By.directive(GamespaceQuizStub)).componentInstance as GamespaceQuizStub;
    return { ...result, session, vmApi, gamespaceApi, config, quiz, user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }) };
  }

  /**
   * Verifies: the gamespace's markdown and its challenge text render, and the quiz gets the game.
   * Interacts with: ngx-markdown (real), the quiz stub's state input.
   * Data: markdown with a heading; challenge text with bold text.
   */
  it('renders the gamespace document and challenge text and passes the game to the quiz', async () => {
    const game = gameState({ challenge: { text: 'Find the **flag**.' } as GameState['challenge'] });
    const { quiz } = await renderState({ game });

    expect(screen.getByRole('heading', { name: 'Welcome to Packet Hunt' })).toBeInTheDocument();
    expect(screen.getByText('flag').tagName).toBe('STRONG');
    expect(quiz().state).toBe(game);
  });

  /**
   * Verifies: an active gamespace lists a console button per VM, and a click opens that VM's console by its
   * name without the isolation tag, in the gamespace's session.
   * Interacts with: ConfigService.openConsole (stubbed).
   * Data: an active gamespace with VMs kali#gs-1 and win10#gs-1.
   */
  it('lists the VMs of an active gamespace and opens a VM console', async () => {
    const { config, user } = await renderState();

    expect(screen.getByRole('heading', { name: 'Gamespace Resources' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'win10#gs-1' }));

    expect(screen.getByRole('button', { name: 'kali#gs-1' })).toBeInTheDocument();
    expect(config.openConsole).toHaveBeenCalledExactlyOnceWith({ name: 'win10', sessionId: 'gs-1' });
  });

  /**
   * Verifies: Destroy asks for confirmation, then stops the gamespace, shows a spinner while it runs, and shows
   * the stopped game (Deploy instead of VMs).
   * Interacts with: the real ConfirmButtonComponent, GamespaceService.stop (held open, then answers).
   * Data: an active gamespace with two VMs.
   */
  it('destroys the resources after confirmation and shows a spinner meanwhile', async () => {
    const stopped = new Subject<GameState>();
    const { gamespaceApi, user, container, fixture } = await renderState({ gamespaceApi: { stop: vi.fn(() => stopped) } });

    await user.click(screen.getByRole('button', { name: 'Destroy' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(gamespaceApi.stop).toHaveBeenCalledExactlyOnceWith('gs-1');
    expect(container.querySelector('app-spinner')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'kali#gs-1' })).not.toBeInTheDocument();

    stopped.next(gameState({ vms: [] }));
    stopped.complete();
    fixture.detectChanges();

    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'kali#gs-1' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deploy' })).toBeInTheDocument();
  });

  /**
   * Verifies: an active gamespace with no VMs offers Deploy, which starts it and shows the deployed VMs; a game
   * whose challenge has questions then shows the Challenge Questions heading, and the quiz gets the new game.
   * Interacts with: the real ConfirmButtonComponent, GamespaceService.start, the quiz stub.
   * Data: an active gamespace with no VMs; start returns one with a VM and a question.
   */
  it('deploys an active gamespace that has no VMs', async () => {
    const started = gameState({
      vms: [vmState('kali')],
      challenge: { text: '', questions: [{ text: 'What port?' }] } as GameState['challenge'],
    });
    const { gamespaceApi, user, quiz } = await renderState({
      game: gameState({ vms: [] }),
      gamespaceApi: { start: vi.fn(() => of(started)) },
    });
    expect(screen.queryByRole('heading', { name: 'Challenge Questions' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(gamespaceApi.start).toHaveBeenCalledExactlyOnceWith('gs-1');
    expect(screen.getByRole('button', { name: 'kali#gs-1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deploy' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Challenge Questions' })).toBeInTheDocument();
    expect(quiz().state).toBe(started);
  });

  /**
   * Verifies: an ended gamespace shows no resources section to a player.
   * Interacts with: the game input.
   * Data: an inactive gamespace; a plain user.
   */
  it('shows no resources for an ended gamespace', async () => {
    await renderState({ game: endedGame() });

    expect(screen.queryByRole('heading', { name: 'Gamespace Resources' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deploy' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: a failed Deploy or Destroy clears the spinner, leaves the controls as they were and shows the error.
   * Interacts with: the real ConfirmButtonComponent, GamespaceService.start/stop (fail), the real ErrorDivComponent,
   * captureUnhandledRxErrors.
   * Data: an active gamespace without VMs (Deploy) or with VMs (Destroy); the request fails with a 500.
   */
  it.each([
    { button: 'Deploy', method: 'start' as const, vms: [] as VmState[] },
    { button: 'Destroy', method: 'stop' as const, vms: [vmState('kali')] },
  ])('shows a failed $button', async ({ button, method, vms }) => {
    const errors = captureUnhandledRxErrors();
    const failure = new HttpErrorResponse({ status: 500, statusText: 'Server Error' });
    const { user, container, gamespaceApi } = await renderState({
      game: gameState({ vms }),
      gamespaceApi: endpointStub(GamespaceService, method, vi.fn(() => throwError(() => failure))),
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: button }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await flush();

    expect(gamespaceApi[method]).toHaveBeenCalledExactlyOnceWith('gs-1');
    expect(errors).toEqual([]);
    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: button })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(failure.message);
  });

  describe('orphaned-VM notice', () => {
    /**
     * Verifies: an admin viewing an ended gamespace whose VMs still exist sees the admin notice with the
     * count and links to the Machines and Gamespaces admin pages.
     * Interacts with: real UserService (admin), VmService.list.
     * Data: an admin; an ended gamespace; two VMs still listed for it.
     */
    it('warns an admin that an ended gamespace still has VMs', async () => {
      const { vmApi } = await renderState({ user: apiUser({ isAdmin: true }), game: endedGame(), orphans: [{ id: 'a' }, { id: 'b' }] });

      expect(vmApi.list).toHaveBeenCalledExactlyOnceWith('gs-1');
      const notice = screen.getByText('Admin Notice:').parentElement!;
      expect(notice).toHaveTextContent('This gamespace has ended, but 2 VMs still exist in the hypervisor.');
      expect(within(notice).getByRole('link', { name: 'Machines' })).toHaveAttribute('href', '/admin/machines');
      expect(within(notice).getByRole('link', { name: 'Gamespaces' })).toHaveAttribute('href', '/admin/gamespaces');
    });

    /**
     * Verifies: the notice uses the singular for one VM.
     * Interacts with: real UserService (admin), VmService.list, i18nPlural.
     * Data: an admin; an ended gamespace; one VM still listed.
     */
    it('says one VM in the singular', async () => {
      await renderState({ user: apiUser({ isAdmin: true }), game: endedGame(), orphans: [{ id: 'a' }] });

      expect(screen.getByText('Admin Notice:').parentElement).toHaveTextContent('but 1 VM still exists in the hypervisor.');
    });

    /**
     * Verifies: an observer (with creator and builder too, but not admin) sees no notice for the same
     * ended gamespace, and the VM list is not even requested.
     * Interacts with: real UserService (observer), VmService.list.
     * Data: an observer/creator/builder without isAdmin; an ended gamespace whose VMs still exist.
     */
    it('hides the orphaned-VM notice from an observer', async () => {
      const { vmApi } = await renderState({
        user: apiUser({ isObserver: true, isCreator: true, isBuilder: true }),
        game: endedGame(),
        orphans: [{ id: 'a' }, { id: 'b' }],
      });

      expect(vmApi.list).not.toHaveBeenCalled();
      expect(screen.queryByText('Admin Notice:')).not.toBeInTheDocument();
    });

    /**
     * Verifies: when the half-hourly profile refresh reports the user is no longer an admin, the notice goes away.
     * Interacts with: real UserService (its 30-minute re-registration), ProfileService.register (stubbed), VmService.list.
     * Data: an admin who sees the notice; the refresh returns the same user as an observer.
     */
    it('hides the notice once the user is no longer an admin', async () => {
      const { session, fixture } = await renderState({ user: apiUser({ isAdmin: true }), game: endedGame(), orphans: [{ id: 'a' }, { id: 'b' }] });
      expect(screen.getByText('Admin Notice:')).toBeInTheDocument();

      session.profileApi.register.mockReturnValue(of(apiUser({ isObserver: true })));
      vi.advanceTimersByTime(1_800_000);
      fixture.detectChanges();

      expect(screen.queryByText('Admin Notice:')).not.toBeInTheDocument();
    });

    /**
     * Verifies: an admin sees no notice, and no VM list is requested, while the gamespace is active, nor when
     * an ended gamespace has no VMs left.
     * Interacts with: real UserService (admin), VmService.list.
     * Data: an admin; an active gamespace, or an ended one with no VMs listed.
     */
    it.each([
      { state: 'active', game: gameState(), listed: false },
      { state: 'ended with no VMs left', game: endedGame(), listed: true },
    ])('shows an admin no notice when the gamespace is $state', async ({ game, listed }) => {
      const { vmApi } = await renderState({ user: apiUser({ isAdmin: true }), game, orphans: [] });

      expect(vmApi.list).toHaveBeenCalledTimes(listed ? 1 : 0);
      expect(screen.queryByText('Admin Notice:')).not.toBeInTheDocument();
    });
  });
});
