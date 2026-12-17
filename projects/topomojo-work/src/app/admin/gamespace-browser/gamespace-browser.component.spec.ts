// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { By } from '@angular/platform-browser';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { AlertModule } from 'ngx-bootstrap/alert';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { BehaviorSubject, Observable, of, throwError } from 'rxjs';
import { GamespaceService } from '../../api/gamespace.service';
import { Gamespace, Search, TimeWindow, Vm } from '../../api/gen/models';
import { VmService } from '../../api/vm.service';
import { ApiStub } from '../../test-utils/api-stub';
import { captureUnhandledRxErrors, flush } from '../../test-utils/unhandled-rx-errors';
import { renderComponent } from '../../test-utils/render-component';
import { CamelspacePipe } from '../../utility/camelspace.pipe';
import { ConfirmButtonComponent } from '../../utility/confirm-button/confirm-button.component';
import { CountdownPipe } from '../../utility/countdown.pipe';
import { ErrorDivComponent } from '../../utility/error-div/error-div.component';
import { UntagPipe } from '../../utility/untag.pipe';
import { GamespaceBrowserComponent } from './gamespace-browser.component';

@Component({ selector: 'app-pager', template: '', standalone: false })
class PagerStub {
  @Input() skip = 0;
  @Input() take = 0;
  @Input() count = 0;
  @Output() changed = new EventEmitter<number>();
}

@Component({ selector: 'app-vm-controller', template: '', standalone: false })
class VmControllerStub {
  @Input() vm: Vm = {};
  @Input() hideDelete = false;
  @Input() fullbleed = true;
}

@Component({ selector: 'app-gamespace-detail', template: '', standalone: false })
class GamespaceDetailStub {
  @Input() detail: unknown;
  @Input() gamespace!: Gamespace;
}

const minutes = (n: number) => n * 60_000;

function session(countdown: number): TimeWindow {
  return { isBefore: false, isDuring: true, isAfter: false, window: 0, countdown };
}

function gamespace(overrides: Partial<Gamespace> & { id: string }): Gamespace {
  return {
    managerId: 'u1',
    managerName: 'Manager',
    audience: '',
    name: 'Workspace',
    slug: 'workspace',
    whenCreated: new Date('2026-01-01T00:00:00Z'),
    startTime: new Date('2026-01-01T00:00:00Z'),
    endTime: new Date('0001-01-01T00:00:00Z'),
    expirationTime: new Date('2026-01-01T02:00:00Z'),
    isActive: true,
    checked: false,
    session: session(minutes(30)),
    gameOver: false,
    ...overrides,
  };
}

const fixtures = (): Gamespace[] => [
  gamespace({ id: 'aaaaaaaa-1111', managerName: 'Carol', name: 'Pivot', session: session(minutes(45)), whenCreated: new Date('2026-02-01T00:00:00Z') }),
  gamespace({ id: 'bbbbbbbb-2222', managerName: 'alice', name: 'Recon', session: session(minutes(10)), whenCreated: new Date('2026-03-01T00:00:00Z') }),
  gamespace({ id: 'cccccccc-3333', managerName: 'Bob', name: 'Exfil', session: session(minutes(90)), whenCreated: new Date('2026-01-15T00:00:00Z') }),
];

const vms: Vm[] = [
  { id: 'vm-1', name: 'kali#aaaaaaaa-1111' },
  { id: 'vm-2', name: 'win10#aaaaaaaa-1111' },
];

describe('GamespaceBrowserComponent', () => {
  // The list loads through debounceTime(500) and a 60 s interval, which rxjs
  // schedules with setInterval and measures with Date.now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  interface Options {
    fullAdminView?: boolean;
    list?: () => Observable<Gamespace[]>;
    favorites?: string[];
    favorite?: () => Observable<void>;
  }

  async function renderBrowser(options: Options = {}) {
    const favorites$ = new BehaviorSubject(new Set<string>(options.favorites ?? []));
    const searches: Search[] = [];
    const gamespaceApi = {
      list: vi.fn((search: Search) => {
        searches.push(structuredClone(search));
        return options.list ? options.list() : of(fixtures());
      }),
      challenge: vi.fn((id: string) => of({ id, text: 'challenge detail' })),
      delete: vi.fn((_id: string) => of(null)),
      syncGamespaceFavorites: vi.fn(() => of(favorites$.value)),
      gamespaceFavorites$: favorites$.asObservable(),
      favoriteGamespace: vi.fn(options.favorite ?? ((_id: string) => of(undefined))),
      unfavoriteGamespace: vi.fn((_id: string) => of(undefined)),
      listGamespaceFavorites: vi.fn(() => of(['bbbbbbbb-2222'])),
    } satisfies ApiStub<GamespaceService>;
    const vmApi = {
      list: vi.fn((_filter: string) => of(vms)),
    } satisfies ApiStub<VmService>;
    const result = await renderComponent(GamespaceBrowserComponent, {
      declarations: [PagerStub, VmControllerStub, GamespaceDetailStub, ConfirmButtonComponent, CountdownPipe, UntagPipe, ErrorDivComponent, CamelspacePipe],
      imports: [FontAwesomeModule, TooltipModule, AlertModule],
      componentInputs: { fullAdminView: options.fullAdminView ?? true },
      providers: [
        { provide: GamespaceService, useValue: gamespaceApi },
        { provide: VmService, useValue: vmApi },
      ],
    });
    await settle(result.fixture);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    return { ...result, gamespaceApi, vmApi, searches, user };
  }

  async function settle(fixture: { detectChanges: () => void }) {
    await vi.advanceTimersByTimeAsync(500);
    fixture.detectChanges();
  }

  function rows(container: Element): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>('.workspace-row'));
  }

  /** The short ids of the listed gamespaces, top to bottom. */
  function ids(container: Element): string[] {
    return rows(container).map((r) => r.querySelector('.pop-success, .pop-dark')?.textContent?.trim() ?? '');
  }

  /**
   * Verifies: active gamespaces are listed by time left, each with its short id, time left, created date,
   * manager and workspace name.
   * Interacts with: GamespaceService.list, real CountdownPipe.
   * Data: three active gamespaces with 45, 10 and 90 minutes left.
   */
  it('lists the active gamespaces by time left', async () => {
    const { container, searches } = await renderBrowser();

    expect(searches[0]).toEqual({ term: '', filter: ['all', 'active'] });
    expect(ids(container)).toEqual(['bbbbbbbb', 'aaaaaaaa', 'cccccccc']);
    const first = rows(container)[0];
    expect(within(first).getByText('10m')).toBeInTheDocument();
    expect(within(first).getByText('alice')).toBeInTheDocument();
    expect(within(first).getByText(/Recon/)).toBeInTheDocument();
  });

  /**
   * Verifies: a finished gamespace's id is styled dark and a running one's green.
   * Interacts with: the gameOver flag the API service sets.
   * Data: the second gamespace has gameOver true.
   */
  it('marks finished gamespaces dark and running ones green', async () => {
    const { container } = await renderBrowser({
      list: () => of([gamespace({ id: 'aaaaaaaa-1111' }), gamespace({ id: 'dddddddd-4444', gameOver: true, session: session(minutes(60)) })]),
    });

    expect(within(container as HTMLElement).getByText('aaaaaaaa')).toHaveClass('pop-success');
    expect(within(container as HTMLElement).getByText('dddddddd')).toHaveClass('pop-dark');
  });

  /**
   * Verifies: in full admin view every delete and select control shows: Delete Selected, select all, and
   * each row's select and Delete buttons.
   * Interacts with: the fullAdminView input.
   * Data: fullAdminView true; three gamespaces.
   */
  it('shows the delete and select controls in full admin view', async () => {
    await renderBrowser({ fullAdminView: true });

    expect(screen.getByRole('button', { name: 'Delete Selected' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select or deselect all gamespaces in the current list.' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Select gamespace' })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Delete this gamespace and its associated VMs.' })).toHaveLength(3);
  });

  /**
   * Verifies: without full admin view (the Observe page) no delete or select control shows, while View
   * and Refresh stay.
   * Interacts with: the fullAdminView input.
   * Data: fullAdminView false; three gamespaces.
   */
  it('hides the delete and select controls outside full admin view', async () => {
    await renderBrowser({ fullAdminView: false });

    expect(screen.queryByRole('button', { name: 'Delete Selected' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select or deselect all gamespaces in the current list.' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select gamespace' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete this gamespace and its associated VMs.' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Favorite gamespace' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Expand to view gamespace details and VM state.' })).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });

  /**
   * Verifies: View loads the gamespace's challenge and VMs, shows each VM by its untagged name with a VM
   * controller that may delete in full admin view, and passes both to the detail panel; View again closes it.
   * Interacts with: GamespaceService.challenge, VmService.list, VmControllerStub, GamespaceDetailStub.
   * Data: fullAdminView true; the gamespace with 45 minutes left; two VMs.
   */
  it('expands a gamespace to its VMs and detail in full admin view', async () => {
    const { fixture, gamespaceApi, vmApi, user, container } = await renderBrowser({ fullAdminView: true });
    const row = rows(container)[1];

    await user.click(within(row).getByRole('button', { name: 'Expand to view gamespace details and VM state.' }));

    expect(gamespaceApi.challenge).toHaveBeenCalledWith('aaaaaaaa-1111');
    expect(vmApi.list).toHaveBeenCalledWith('aaaaaaaa-1111');
    expect(within(row).getByText('kali')).toBeInTheDocument();
    expect(within(row).getByText('win10')).toBeInTheDocument();
    const controllers = fixture.debugElement.queryAll(By.directive(VmControllerStub))
      .map((d) => d.componentInstance as VmControllerStub);
    expect(controllers.map((c) => c.vm.id)).toEqual(['vm-1', 'vm-2']);
    expect(controllers.map((c) => c.hideDelete)).toEqual([false, false]);
    expect(controllers.map((c) => c.fullbleed)).toEqual([false, false]);
    const detail = fixture.debugElement.query(By.directive(GamespaceDetailStub)).componentInstance as GamespaceDetailStub;
    expect(detail.detail).toEqual({ id: 'aaaaaaaa-1111', text: 'challenge detail' });
    expect(detail.gamespace.id).toBe('aaaaaaaa-1111');

    await user.click(within(row).getByRole('button', { name: 'Expand to view gamespace details and VM state.' }));
    expect(fixture.debugElement.query(By.directive(GamespaceDetailStub))).toBeNull();
  });

  /**
   * Verifies: outside full admin view the expanded VMs' controllers hide their delete control.
   * Interacts with: VmControllerStub's hideDelete input.
   * Data: fullAdminView false; two VMs.
   */
  it('hides VM delete in the expanded view outside full admin view', async () => {
    const { fixture, user, container } = await renderBrowser({ fullAdminView: false });

    await user.click(within(rows(container)[0]).getByRole('button', { name: 'Expand to view gamespace details and VM state.' }));

    const controllers = fixture.debugElement.queryAll(By.directive(VmControllerStub))
      .map((d) => d.componentInstance as VmControllerStub);
    expect(controllers.map((c) => c.hideDelete)).toEqual([true, true]);
  });

  /**
   * Verifies: confirming a row's Delete deletes that gamespace and removes its row.
   * Interacts with: real ConfirmButtonComponent, GamespaceService.delete.
   * Data: full admin view; the first listed gamespace (bbbbbbbb).
   */
  it('deletes a gamespace once confirmed and removes its row', async () => {
    const { gamespaceApi, user, container } = await renderBrowser();
    const row = rows(container)[0];

    await user.click(within(row).getByRole('button', { name: 'Delete this gamespace and its associated VMs.' }));
    await user.click(within(row).getByRole('button', { name: 'Confirm' }));

    expect(gamespaceApi.delete).toHaveBeenCalledWith('bbbbbbbb-2222');
    expect(ids(container)).toEqual(['aaaaaaaa', 'cccccccc']);
  });

  /**
   * Verifies: Delete Selected deletes only the selected gamespaces, and a selected row's button reads Deselect.
   * Interacts with: the row select buttons, real ConfirmButtonComponent, GamespaceService.delete.
   * Data: the first and third rows selected, then the third deselected and re-selected.
   */
  it('deletes the selected gamespaces', async () => {
    const { gamespaceApi, user, container } = await renderBrowser();
    const [first, , third] = rows(container);

    await user.click(within(first).getByRole('button', { name: 'Select gamespace' }));
    await user.click(within(third).getByRole('button', { name: 'Select gamespace' }));
    await user.click(within(third).getByRole('button', { name: 'Deselect gamespace' }));
    await user.click(within(third).getByRole('button', { name: 'Select gamespace' }));
    expect(within(first).getByRole('button', { name: 'Deselect gamespace' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Selected' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(gamespaceApi.delete.mock.calls).toEqual([['bbbbbbbb-2222'], ['cccccccc-3333']]);
    expect(ids(container)).toEqual(['aaaaaaaa']);
  });

  /**
   * Verifies: select all marks every row selected, and a second click clears them.
   * Interacts with: the select-all button, the row select buttons.
   * Data: three gamespaces.
   */
  it('selects and deselects every gamespace with the select-all button', async () => {
    const { user } = await renderBrowser();
    const all = screen.getByRole('button', { name: 'Select or deselect all gamespaces in the current list.' });

    await user.click(all);
    expect(screen.getAllByRole('button', { name: 'Deselect gamespace' })).toHaveLength(3);

    await user.click(all);
    expect(screen.getAllByRole('button', { name: 'Select gamespace' })).toHaveLength(3);
  });

  /**
   * Verifies: typing a search term reloads the list from the first page with that term.
   * Interacts with: the search box, GamespaceService.list.
   * Data: term "pivot".
   */
  it('searches by the typed term from the first page', async () => {
    const { fixture, gamespaceApi, searches, user } = await renderBrowser();

    await user.type(screen.getByRole('searchbox', { name: 'search gamespaces' }), 'pivot');
    await settle(fixture);

    expect(gamespaceApi.list).toHaveBeenCalledTimes(2);
    expect(searches[1]).toEqual({ term: 'pivot', filter: ['all', 'active'], skip: 0, take: 100 });
  });

  /**
   * Verifies: the inactive filter reloads the list with the inactive filter and hides the favorite stars.
   * Interacts with: the filter buttons, GamespaceService.list.
   * Data: the inactive button, then active again.
   */
  it('switches between the active and inactive filters', async () => {
    const { fixture, searches, user } = await renderBrowser();
    expect(screen.getAllByRole('button', { name: 'Favorite gamespace' })).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Show inactive gamespaces (completed or expired).' }));
    await settle(fixture);

    expect(searches[1]).toEqual({ term: '', filter: ['all', 'inactive'], skip: 0, take: 100 });
    expect(screen.queryByRole('button', { name: 'Favorite gamespace' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show active gamespaces (currently running).' }));
    await settle(fixture);
    expect(searches[2]).toEqual({ term: '', filter: ['all', 'active'], skip: 0, take: 100 });
  });

  /**
   * Verifies: Refresh reloads, the list reloads every minute, and the pagers get the page and its count.
   * Interacts with: the Refresh button, the 60 s interval, PagerStub inputs.
   * Data: three gamespaces.
   */
  it('reloads on Refresh and every minute, and tells the pagers the count', async () => {
    const { fixture, gamespaceApi, user } = await renderBrowser();

    const pagers = fixture.debugElement.queryAll(By.directive(PagerStub)).map((d) => d.componentInstance as PagerStub);
    expect(pagers.map((p) => [p.skip, p.take, p.count])).toEqual([[0, 100, 3], [0, 100, 3]]);

    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await settle(fixture);
    expect(gamespaceApi.list).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(gamespaceApi.list).toHaveBeenCalledTimes(3);
  });

  /**
   * Verifies: a pager's changed output loads that page.
   * Interacts with: PagerStub's changed output, GamespaceService.list.
   * Data: the bottom pager emits 100.
   */
  it('loads the page a pager asks for', async () => {
    const { fixture, searches } = await renderBrowser();
    const pagers = fixture.debugElement.queryAll(By.directive(PagerStub)).map((d) => d.componentInstance as PagerStub);

    pagers[1].changed.emit(100);
    await settle(fixture);

    expect(searches[1]).toEqual({ term: '', filter: ['all', 'active'], skip: 100, take: 100 });
    expect(pagers[0].skip).toBe(100);
  });

  /**
   * Verifies: each sort header orders the rows, and a second click reverses them; ID starts descending,
   * the others ascending.
   * Interacts with: the sort headers.
   * Data: three gamespaces; one row per header with its first-click order.
   */
  it.each([
    ['Sort by gamespace ID.', ['cccccccc', 'bbbbbbbb', 'aaaaaaaa']],
    ['Sort by creation date.', ['cccccccc', 'aaaaaaaa', 'bbbbbbbb']],
    ['Sort by manager name and workspace title.', ['bbbbbbbb', 'cccccccc', 'aaaaaaaa']],
  ])('sorts with "%s"', async (header, firstClick) => {
    const { user, container } = await renderBrowser();

    await user.click(screen.getByRole('button', { name: header }));
    expect(ids(container)).toEqual(firstClick);

    await user.click(screen.getByRole('button', { name: header }));
    expect(ids(container)).toEqual([...firstClick].reverse());
  });

  /**
   * Verifies: clicking the time-left header reverses the default order.
   * Interacts with: the time-left sort header.
   * Data: three gamespaces.
   */
  it('reverses the time-left order', async () => {
    const { user, container } = await renderBrowser();

    await user.click(screen.getByRole('button', { name: 'Sort by remaining time (active gamespaces).' }));

    expect(ids(container)).toEqual(['cccccccc', 'aaaaaaaa', 'bbbbbbbb']);
  });

  /**
   * Verifies: a favorite gamespace is pinned to the top with an Unfavorite button.
   * Interacts with: GamespaceService.syncGamespaceFavorites and gamespaceFavorites$.
   * Data: cccccccc (90 minutes left, last by time) is a favorite.
   */
  it('pins favorite gamespaces to the top', async () => {
    const { gamespaceApi, container } = await renderBrowser({ favorites: ['cccccccc-3333'] });

    expect(gamespaceApi.syncGamespaceFavorites).toHaveBeenCalledTimes(1);
    expect(ids(container)).toEqual(['cccccccc', 'bbbbbbbb', 'aaaaaaaa']);
    expect(within(rows(container)[0]).getByRole('button', { name: 'Unfavorite gamespace' })).toBeInTheDocument();
  });

  /**
   * Verifies: starring a gamespace favorites it through the API and then shows the API's favorites list.
   * Interacts with: GamespaceService.favoriteGamespace, GamespaceService.listGamespaceFavorites.
   * Data: aaaaaaaa starred; the API then reports only bbbbbbbb as favorite.
   */
  it('favorites a gamespace and then shows the API favorites', async () => {
    const { gamespaceApi, user, container } = await renderBrowser();

    await user.click(within(rows(container)[1]).getByRole('button', { name: 'Favorite gamespace' }));

    expect(gamespaceApi.favoriteGamespace).toHaveBeenCalledWith('aaaaaaaa-1111');
    expect(gamespaceApi.listGamespaceFavorites).toHaveBeenCalledTimes(1);
    expect(within(rows(container)[0]).getByRole('button', { name: 'Unfavorite gamespace' })).toBeInTheDocument();
    expect(ids(container)[0]).toBe('bbbbbbbb');
  });

  /**
   * Verifies: unstarring a favorite unfavorites it through the API.
   * Interacts with: GamespaceService.unfavoriteGamespace.
   * Data: cccccccc is a favorite and is unstarred.
   */
  it('unfavorites a favorite gamespace', async () => {
    const { gamespaceApi, user, container } = await renderBrowser({ favorites: ['cccccccc-3333'] });

    await user.click(within(rows(container)[0]).getByRole('button', { name: 'Unfavorite gamespace' }));

    expect(gamespaceApi.unfavoriteGamespace).toHaveBeenCalledWith('cccccccc-3333');
    expect(gamespaceApi.favoriteGamespace).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a failed favorite request puts the star back and shows the error.
   * Interacts with: GamespaceService.favoriteGamespace (fails), the real ErrorDivComponent, captureUnhandledRxErrors.
   * Data: aaaaaaaa starred; the request fails with a 500.
   */
  it('restores the star and shows the error when favoriting fails', async () => {
    const errors = captureUnhandledRxErrors();
    const { fixture, user, container } = await renderBrowser({ favorite: () => throwError(() => new Error('The favorite failed.')) });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(within(rows(container)[1]).getByRole('button', { name: 'Favorite gamespace' }));
    await flush();
    fixture.detectChanges();

    expect(screen.getAllByRole('button', { name: 'Favorite gamespace' })).toHaveLength(3);
    expect(ids(container)).toEqual(['bbbbbbbb', 'aaaaaaaa', 'cccccccc']);
    expect(errors).toEqual([]);
    expect(screen.getByRole('alert')).toHaveTextContent('The favorite failed.');
  });
});
