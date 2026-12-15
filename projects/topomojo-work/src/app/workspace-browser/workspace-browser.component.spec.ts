// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, EventEmitter, Input, Output, inject, provideEnvironmentInitializer } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { fireEvent, screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { BehaviorSubject, Observable, of, Subject, throwError } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { GamespaceService } from '../api/gamespace.service';
import { Gamespace, Search, WorkspaceSummary } from '../api/gen/models';
import { WorkspaceService } from '../api/workspace.service';
import { ConfigService, LocalAppSettings } from '../config.service';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { WorkspaceBrowserComponent } from './workspace-browser.component';

@Component({ selector: 'app-pager', template: '', standalone: false })
class PagerStubComponent {
  @Input() skip = 0;
  @Input() take = 0;
  @Input() count = 0;
  @Output() changed = new EventEmitter<number>();
}

@Component({ selector: 'app-workspace-card', template: '', standalone: false })
class WorkspaceCardStubComponent {
  @Input() workspace!: WorkspaceSummary;
  @Input() isFavorite = false;
  @Output() favoriteToggle = new EventEmitter<void>();
}

@Component({ selector: 'app-gamespace-card', template: '', standalone: false })
class GamespaceCardStubComponent {
  @Input() gamespace!: Gamespace;
  @Input() isFavorite = false;
  @Input() canFavorite = true;
  @Output() favoriteToggle = new EventEmitter<void>();
}

function summary(id: string, name: string): WorkspaceSummary {
  return { id, name, slug: '', description: '', author: '', audience: '', whenCreated: '', lastActivity: '' };
}

// An active gamespace has a startTime; a playable workspace (the 'play' list) has none.
function activeGamespace(id: string, name: string): Gamespace {
  return { id, name, startTime: new Date('2026-12-01T10:00:00Z') } as Gamespace;
}

describe('WorkspaceBrowserComponent', () => {
  // The lists reload 150 ms after each refresh (rxjs debounceTime: setInterval and Date.now).
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  interface RenderOptions {
    workspaces?: WorkspaceSummary[];
    playable?: WorkspaceSummary[];
    active?: Gamespace[];
    favorites?: string[];
    local?: LocalAppSettings;
    list?: (search: Search) => Observable<WorkspaceSummary[]>;
    favoriteWorkspace?: (id: string) => Observable<void>;
    unfavoriteWorkspace?: (id: string) => Observable<void>;
  }

  async function renderBrowser(options: RenderOptions = {}) {
    const { workspaces = [], playable = [], active = [], favorites = [], local } = options;
    const favorites$ = new BehaviorSubject<Set<string>>(new Set(favorites));
    const workspaceApi = {
      list: vi.fn(
        options.list ??
          ((search: Search) => of((search.filter?.includes('play') ? playable : workspaces).map((w) => ({ ...w })))),
      ),
      workspaceFavorites$: favorites$.asObservable(),
      syncWorkspaceFavorites: vi.fn(() => of(favorites$.value)),
      favoriteWorkspace: vi.fn(options.favoriteWorkspace ?? ((_id: string) => of(undefined))),
      unfavoriteWorkspace: vi.fn(options.unfavoriteWorkspace ?? ((_id: string) => of(undefined))),
    } satisfies ApiStub<WorkspaceService>;
    const gamespaceApi = {
      list: vi.fn((_search: Search) => of(active.map((g) => ({ ...g })))),
    } satisfies ApiStub<GamespaceService>;
    const result = await renderComponent(WorkspaceBrowserComponent, {
      imports: [FontAwesomeModule, TooltipModule],
      declarations: [PagerStubComponent, WorkspaceCardStubComponent, GamespaceCardStubComponent],
      providers: [
        { provide: WorkspaceService, useValue: workspaceApi },
        { provide: GamespaceService, useValue: gamespaceApi },
        // The real ConfigService keeps browse mode and term in localStorage; seed it before the browser reads it.
        ...(local ? [provideEnvironmentInitializer(() => inject(ConfigService).updateLocal(local))] : []),
      ],
    });
    const settle = async () => {
      await vi.advanceTimersByTimeAsync(150);
      result.fixture.detectChanges();
    };
    await settle();
    const stubs = <T>(type: new (...args: never[]) => T) =>
      result.fixture.debugElement.queryAll(By.directive(type)).map((d) => d.componentInstance as T);
    const config = TestBed.inject(ConfigService);
    return { ...result, workspaceApi, gamespaceApi, favorites$, settle, stubs, config };
  }

  /**
   * Verifies: the workspace view lists my workspaces, favorites first and then by name, syncs favorites
   * once, and passes the count to both pagers.
   * Interacts with: WorkspaceService.list, syncWorkspaceFavorites and workspaceFavorites$, the
   * app-workspace-card and app-pager children (stubs).
   * Data: three workspaces; 'Zulu Lab' is a favorite.
   */
  it('lists my workspaces with favorites first', async () => {
    const { workspaceApi, gamespaceApi, stubs } = await renderBrowser({
      workspaces: [summary('ws-b', 'Bravo Lab'), summary('ws-z', 'Zulu Lab'), summary('ws-a', 'Alpha Lab')],
      favorites: ['ws-z'],
    });

    expect(workspaceApi.syncWorkspaceFavorites).toHaveBeenCalledTimes(1);
    expect(workspaceApi.list).toHaveBeenCalledWith({ term: '', take: 100, filter: ['my'] });
    expect(gamespaceApi.list).not.toHaveBeenCalled();
    expect(stubs(WorkspaceCardStubComponent).map((c) => [c.workspace.name, c.isFavorite])).toEqual([
      ['Zulu Lab', true],
      ['Alpha Lab', false],
      ['Bravo Lab', false],
    ]);
    expect(stubs(GamespaceCardStubComponent)).toEqual([]);
    expect(stubs(PagerStubComponent).map((p) => [p.skip, p.take, p.count])).toEqual([
      [0, 100, 3],
      [0, 100, 3],
    ]);
    expect(screen.getByRole('searchbox', { name: 'search term' })).toHaveAttribute('placeholder', 'workspace');
  });

  /**
   * Verifies: the gamespace view lists active gamespaces first, then playable workspaces with favorites
   * first; only playable ones can be favorited, and the mode and term are saved.
   * Interacts with: GamespaceService.list, WorkspaceService.list ('play'), the gamespace mode button,
   * app-gamespace-card (stub), the real ConfigService.
   * Data: one active gamespace, two playable workspaces, one of them a favorite.
   */
  it('lists active gamespaces first in the gamespace view', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { gamespaceApi, workspaceApi, stubs, settle, config } = await renderBrowser({
      active: [activeGamespace('gs-1', 'Zulu Session')],
      playable: [summary('ws-b', 'Bravo Lab'), summary('ws-c', 'Charlie Lab')],
      favorites: ['ws-c'],
    });

    await user.click(screen.getByRole('button', { name: /gamespace/ }));
    await settle();

    expect(gamespaceApi.list).toHaveBeenCalledWith({ term: '', take: 100, filter: ['active'] });
    expect(workspaceApi.list).toHaveBeenCalledWith({ term: '', take: 100, filter: ['play'] });
    expect(stubs(WorkspaceCardStubComponent)).toEqual([]);
    expect(stubs(GamespaceCardStubComponent).map((c) => [c.gamespace.name, c.canFavorite, c.isFavorite])).toEqual([
      ['Zulu Session', false, false],
      ['Charlie Lab', true, true],
      ['Bravo Lab', true, false],
    ]);
    expect(stubs(PagerStubComponent)[0].count).toBe(3);
    expect(screen.getByRole('searchbox', { name: 'search term' })).toHaveAttribute('placeholder', 'gamespace');
    expect(config.getLocal()).toEqual({ browseMode: 'gamespace', browseTerm: '' });
  });

  /**
   * Verifies: the saved browse mode and term are restored when the browser opens.
   * Interacts with: the real ConfigService local settings.
   * Data: saved mode 'gamespace' and term 'kali'.
   */
  it('restores the saved mode and search term', async () => {
    const { gamespaceApi } = await renderBrowser({ local: { browseMode: 'gamespace', browseTerm: 'kali' } });

    expect(screen.getByRole('searchbox', { name: 'search term' })).toHaveValue('kali');
    expect(screen.getByRole('searchbox', { name: 'search term' })).toHaveAttribute('placeholder', 'gamespace');
    expect(gamespaceApi.list).toHaveBeenCalledWith({ term: 'kali', take: 100, filter: ['active'] });
  });

  /**
   * Verifies: switching back to workspaces saves the mode and shows workspace cards.
   * Interacts with: the workspace mode button, the real ConfigService.
   * Data: saved mode 'gamespace'; one workspace.
   */
  it('switches back to the workspace view', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { stubs, config, settle } = await renderBrowser({
      local: { browseMode: 'gamespace' },
      workspaces: [summary('ws-a', 'Alpha Lab')],
    });

    await user.click(screen.getByRole('button', { name: /^workspace/ }));
    await settle();

    expect(config.getLocal().browseMode).toBe('workspace');
    expect(stubs(WorkspaceCardStubComponent).map((c) => c.workspace.name)).toEqual(['Alpha Lab']);
  });

  /**
   * Verifies: typing a term reloads the list once after the debounce, with the term.
   * Interacts with: the search input, WorkspaceService.list.
   * Data: the term 'web'.
   */
  it('searches by the typed term', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { workspaceApi, settle } = await renderBrowser();
    workspaceApi.list.mockClear();

    await user.type(screen.getByRole('searchbox', { name: 'search term' }), 'web');
    await settle();

    expect(workspaceApi.list).toHaveBeenCalledExactlyOnceWith({ term: 'web', take: 100, filter: ['my'] });
  });

  /**
   * Verifies: the pager's change reloads that page, and refresh reloads the same page.
   * Interacts with: app-pager (stub) changed output, the refresh button, WorkspaceService.list.
   * Data: the pager emits 100; then refresh.
   */
  it('loads the page the pager asks for', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { workspaceApi, stubs, settle } = await renderBrowser();
    workspaceApi.list.mockClear();

    stubs(PagerStubComponent)[1].changed.emit(100);
    await settle();
    expect(workspaceApi.list).toHaveBeenLastCalledWith({ term: '', skip: 100, take: 100, filter: ['my'] });
    expect(stubs(PagerStubComponent)[0].skip).toBe(100);

    await user.click(screen.getByRole('button', { name: /refresh/ }));
    await settle();
    expect(workspaceApi.list).toHaveBeenCalledTimes(2);
    expect(workspaceApi.list).toHaveBeenLastCalledWith({ term: '', skip: 100, take: 100, filter: ['my'] });
  });

  /**
   * Verifies: a new search after paging resets the pagers to the first page but still requests the old
   * page offset (current behavior).
   * Interacts with: app-pager (stub), the search input, WorkspaceService.list.
   * Data: paged to 100, then the term 'w' typed.
   */
  it('keeps the previous page offset in the request after a new search (current behavior)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { workspaceApi, stubs, settle } = await renderBrowser();
    stubs(PagerStubComponent)[0].changed.emit(100);
    await settle();

    await user.type(screen.getByRole('searchbox', { name: 'search term' }), 'w');
    await settle();

    expect(stubs(PagerStubComponent)[0].skip).toBe(0);
    // Current behavior.
    expect(workspaceApi.list).toHaveBeenLastCalledWith({ term: 'w', skip: 100, take: 100, filter: ['my'] });
  });

  /**
   * Verifies: Ctrl+O focuses and selects the search box and cancels the browser's open-file shortcut;
   * other keys pass through.
   * Interacts with: the document keydown listener.
   * Data: saved term 'kali'; Ctrl+O, then Ctrl+P.
   */
  it('focuses the search box on Ctrl+O', async () => {
    await renderBrowser({ local: { browseTerm: 'kali' } });
    const input = screen.getByRole('searchbox', { name: 'search term' }) as HTMLInputElement;

    expect(fireEvent.keyDown(document, { ctrlKey: true, code: 'KeyP' })).toBe(true);
    expect(input).not.toHaveFocus();

    expect(fireEvent.keyDown(document, { ctrlKey: true, code: 'KeyO' })).toBe(false);
    expect(input).toHaveFocus();
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]);
  });

  /**
   * Verifies: a favorites update from the service re-sorts the cards.
   * Interacts with: WorkspaceService.workspaceFavorites$ (next).
   * Data: two workspaces; 'Bravo Lab' becomes a favorite.
   */
  it('re-sorts when the favorites change', async () => {
    const { favorites$, stubs, settle } = await renderBrowser({
      workspaces: [summary('ws-a', 'Alpha Lab'), summary('ws-b', 'Bravo Lab')],
    });

    favorites$.next(new Set(['ws-b']));
    await settle();

    expect(stubs(WorkspaceCardStubComponent).map((c) => [c.workspace.name, c.isFavorite])).toEqual([
      ['Bravo Lab', true],
      ['Alpha Lab', false],
    ]);
  });

  /**
   * Verifies: toggling a card's star favorites it on the server and moves it to the top at once.
   * Interacts with: app-workspace-card (stub) favoriteToggle, WorkspaceService.favoriteWorkspace.
   * Data: two workspaces, no favorites; 'Bravo Lab' toggled.
   */
  it('favorites a workspace from its card', async () => {
    const { workspaceApi, stubs, settle } = await renderBrowser({
      workspaces: [summary('ws-a', 'Alpha Lab'), summary('ws-b', 'Bravo Lab')],
    });

    stubs(WorkspaceCardStubComponent)[1].favoriteToggle.emit();
    await settle();

    expect(workspaceApi.favoriteWorkspace).toHaveBeenCalledExactlyOnceWith('ws-b');
    expect(workspaceApi.unfavoriteWorkspace).not.toHaveBeenCalled();
    expect(stubs(WorkspaceCardStubComponent).map((c) => [c.workspace.name, c.isFavorite])).toEqual([
      ['Bravo Lab', true],
      ['Alpha Lab', false],
    ]);
  });

  /**
   * Verifies: toggling a favorite card unfavorites it on the server.
   * Interacts with: app-workspace-card (stub) favoriteToggle, WorkspaceService.unfavoriteWorkspace.
   * Data: one favorite workspace, toggled.
   */
  it('unfavorites a favorite workspace from its card', async () => {
    const { workspaceApi, stubs, settle } = await renderBrowser({
      workspaces: [summary('ws-a', 'Alpha Lab')],
      favorites: ['ws-a'],
    });

    stubs(WorkspaceCardStubComponent)[0].favoriteToggle.emit();
    await settle();

    expect(workspaceApi.unfavoriteWorkspace).toHaveBeenCalledExactlyOnceWith('ws-a');
    expect(workspaceApi.favoriteWorkspace).not.toHaveBeenCalled();
    expect(stubs(WorkspaceCardStubComponent)[0].isFavorite).toBe(false);
  });

  /**
   * Verifies: a favorite the server refuses is rolled back on the card.
   * Interacts with: WorkspaceService.favoriteWorkspace (errors after a delay).
   * Data: one workspace; favoriteWorkspace fails.
   */
  it('rolls back a favorite the server refuses', async () => {
    const response = new Subject<void>();
    const { stubs, settle } = await renderBrowser({
      workspaces: [summary('ws-a', 'Alpha Lab')],
      favoriteWorkspace: () => response,
    });

    stubs(WorkspaceCardStubComponent)[0].favoriteToggle.emit();
    await settle();
    expect(stubs(WorkspaceCardStubComponent)[0].isFavorite).toBe(true);

    response.error(new Error('500'));
    await settle();
    expect(stubs(WorkspaceCardStubComponent)[0].isFavorite).toBe(false);
  });

  /**
   * Verifies: a playable gamespace card's star favorites its workspace; an active gamespace's does nothing.
   * Interacts with: app-gamespace-card (stub) favoriteToggle, WorkspaceService.favoriteWorkspace.
   * Data: gamespace view; one active gamespace and one playable workspace.
   */
  it('favorites only playable gamespaces', async () => {
    const { workspaceApi, stubs, settle } = await renderBrowser({
      local: { browseMode: 'gamespace' },
      active: [activeGamespace('gs-1', 'Alpha Session')],
      playable: [summary('ws-b', 'Bravo Lab')],
    });
    const [activeCard, playableCard] = stubs(GamespaceCardStubComponent);

    activeCard.favoriteToggle.emit();
    playableCard.favoriteToggle.emit();
    await settle();

    expect(workspaceApi.favoriteWorkspace).toHaveBeenCalledExactlyOnceWith('ws-b');
    expect(stubs(GamespaceCardStubComponent).map((c) => [c.gamespace.name, c.isFavorite])).toEqual([
      ['Alpha Session', false],
      ['Bravo Lab', true],
    ]);
  });

  /**
   * Verifies: a failed list load shows an empty list with a message in that view, and the next refresh
   * loads the list again and clears the message.
   * Interacts with: WorkspaceService.list (fails once for the view's filter), the refresh button, the card
   * children (stubs).
   * Data: the workspace view (filter 'my') and the gamespace view (filter 'play'); the first load fails with a
   * 500, then one workspace 'Alpha Lab' comes back.
   */
  it.each([
    ['workspace', 'my', WorkspaceCardStubComponent],
    ['gamespace', 'play', GamespaceCardStubComponent],
  ] as const)('shows a failed %s list and loads it again on refresh', async (mode, filter, card) => {
    let failed = false;
    const { workspaceApi, settle, stubs } = await renderBrowser({
      local: { browseMode: mode },
      list: (search: Search) => {
        if (search.filter?.includes(filter) && !failed) {
          failed = true;
          return throwError(() => new Error('500'));
        }
        return of([summary('ws-a', 'Alpha Lab')]);
      },
    });
    const message = `The ${mode} list could not be loaded.`;

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(stubs<object>(card)).toEqual([]);
    const calls = workspaceApi.list.mock.calls.length;

    await userEvent.click(screen.getByRole('button', { name: /refresh/ }));
    await settle();

    expect(workspaceApi.list.mock.calls.length).toBeGreaterThan(calls);
    expect(workspaceApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ filter: [filter] }));
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(stubs<object>(card)).toHaveLength(1);
  });
});
