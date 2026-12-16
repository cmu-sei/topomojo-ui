// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { AlertModule } from 'ngx-bootstrap/alert';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { BehaviorSubject, Observable, of, throwError } from 'rxjs';
import { ChangedWorkspace, Search, Template, Workspace, WorkspaceSummary } from '../../api/gen/models';
import { WorkspaceService } from '../../api/workspace.service';
import { ApiStub } from '../../test-utils/api-stub';
import { fakeObjectUrls } from '../../test-utils/object-url';
import { renderComponent } from '../../test-utils/render-component';
import { flush } from '../../test-utils/unhandled-rx-errors';
import { ClipspanComponent } from '../../utility/clipspan/clipspan.component';
import { ConfirmButtonComponent } from '../../utility/confirm-button/confirm-button.component';
import { CamelspacePipe } from '../../utility/camelspace.pipe';
import { SpinnerComponent } from '../../utility/spinner/spinner.component';
import { WorkspaceBrowserComponent } from './workspace-browser.component';

@Component({ selector: 'app-pager', template: '', standalone: false })
class PagerStub {
  @Input() skip = 0;
  @Input() take = 0;
  @Input() count = 0;
  @Output() changed = new EventEmitter<number>();
}

@Component({ selector: 'app-vm-controller', template: '', standalone: false })
class VmControllerStub {
  @Input() template: unknown;
  @Input() fullbleed = true;
}

@Component({ selector: 'app-workspace-creator', template: '', standalone: false })
class WorkspaceCreatorStub {}

function summary(overrides: Partial<WorkspaceSummary> & { id: string; name: string }): WorkspaceSummary {
  return { slug: overrides.name, description: '', author: 'Author', audience: '', whenCreated: '', lastActivity: '', ...overrides };
}

const summaries = (): WorkspaceSummary[] => [
  summary({ id: 'ws-red', name: 'red team', author: 'Ann', whenCreated: '2026-01-01T00:00:00Z', lastActivity: '2026-06-01T00:00:00Z' }),
  summary({ id: 'ws-blue', name: 'Blue Team', author: 'Ben', whenCreated: '2026-03-01T00:00:00Z', lastActivity: '2026-04-01T00:00:00Z' }),
  summary({ id: 'ws-cyan', name: 'cyan', author: 'Cal', whenCreated: '2026-02-01T00:00:00Z', lastActivity: '2026-05-01T00:00:00Z' }),
];

function workspace(id: string): Workspace {
  return {
    id,
    name: id,
    description: '',
    tags: '',
    author: 'Ann',
    audience: 'everyone',
    templateScope: 'red',
    templateLimit: 4,
    templates: [{ id: 't-1', name: 'kali' } as Template, { id: 't-2', name: 'win10' } as Template],
    stats: { id, activeGamespaceCount: 0, launchCount: 0, lastActivity: '' },
  };
}

describe('WorkspaceBrowserComponent', () => {
  // The list loads through debounceTime(500) and a 60 s interval, which rxjs
  // schedules with setInterval and measures with Date.now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  interface Options {
    favorites?: string[];
    favorite?: () => Observable<void>;
    download?: () => Observable<unknown>;
    upload?: () => Observable<string[]>;
  }

  async function renderWorkspaces(options: Options = {}) {
    const favorites$ = new BehaviorSubject(new Set<string>(options.favorites ?? []));
    const searches: Search[] = [];
    const workspaceApi = {
      list: vi.fn((search: Search) => {
        searches.push(structuredClone(search));
        return of(summaries());
      }),
      load: vi.fn((id: string) => of(workspace(id))),
      delete: vi.fn((_id: string) => of(null)),
      privilegedUpdate: vi.fn((_w: ChangedWorkspace) => of(null)),
      syncWorkspaceFavorites: vi.fn(() => of(favorites$.value)),
      workspaceFavorites$: favorites$.asObservable(),
      favoriteWorkspace: vi.fn(options.favorite ?? ((_id: string) => of(undefined))),
      unfavoriteWorkspace: vi.fn((_id: string) => of(undefined)),
      downloadWorkspaces: vi.fn(options.download ?? ((_ids: string[]) => of(new Blob(['zip'])))),
      uploadWorkspaces: vi.fn(options.upload ?? ((_files: File[]) => of(['imported red team', 'imported cyan']))),
    } satisfies ApiStub<WorkspaceService>;
    const result = await renderComponent(WorkspaceBrowserComponent, {
      declarations: [PagerStub, VmControllerStub, WorkspaceCreatorStub, ClipspanComponent, ConfirmButtonComponent, SpinnerComponent, CamelspacePipe],
      imports: [FontAwesomeModule, AlertModule, TooltipModule],
      providers: [{ provide: WorkspaceService, useValue: workspaceApi }],
    });
    await settle(result.fixture);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    return { ...result, workspaceApi, searches, user, favorites$ };
  }

  async function settle(fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> }) {
    await vi.advanceTimersByTimeAsync(500);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function rows(container: Element): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>('.workspace-row'));
  }

  function names(container: Element): string[] {
    return rows(container).map((r) => r.querySelector('a')?.textContent?.trim() ?? '');
  }

  function row(container: Element, name: string): HTMLElement {
    return rows(container).find((r) => r.querySelector('a')?.textContent?.trim() === name) as HTMLElement;
  }

  /**
   * Verifies: workspaces are listed newest first, each linking to its Settings tab with its id and author.
   * Interacts with: WorkspaceService.list, WorkspaceService.syncWorkspaceFavorites, the real router link.
   * Data: three workspaces created in January, February and March.
   */
  it('lists the workspaces newest first', async () => {
    const { workspaceApi, searches, container } = await renderWorkspaces();

    expect(workspaceApi.syncWorkspaceFavorites).toHaveBeenCalledTimes(1);
    expect(searches[0]).toEqual({ term: '', skip: 0, take: 100 });
    expect(names(container)).toEqual(['Blue Team', 'cyan', 'red team']);
    const blue = row(container, 'Blue Team');
    expect(within(blue).getByRole('link', { name: 'Open this workspace (Settings tab).' })).toHaveAttribute('href', '/topo/ws-blue');
    expect(within(blue).getByText('ws-blue')).toBeInTheDocument();
    expect(blue).toHaveTextContent('— Ben');
  });

  /**
   * Verifies: typing a term reloads from the first page with it.
   * Interacts with: the search box, WorkspaceService.list.
   * Data: term "red".
   */
  it('searches by the typed term', async () => {
    const { fixture, searches, user } = await renderWorkspaces();

    await user.type(screen.getByRole('searchbox', { name: 'search workspaces' }), 'red');
    await settle(fixture);

    expect(searches).toHaveLength(2);
    expect(searches[1]).toEqual({ term: 'red', skip: 0, take: 100 });
  });

  /**
   * Verifies: Create opens and closes the workspace creator panel.
   * Interacts with: the Create button, WorkspaceCreatorStub.
   * Data: two clicks.
   */
  it('toggles the workspace creator', async () => {
    const { fixture, user } = await renderWorkspaces();
    expect(fixture.debugElement.query(By.directive(WorkspaceCreatorStub))).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Create a new workspace.' }));
    expect(fixture.debugElement.query(By.directive(WorkspaceCreatorStub))).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Create a new workspace.' }));
    expect(fixture.debugElement.query(By.directive(WorkspaceCreatorStub))).toBeNull();
  });

  /**
   * Verifies: View loads the workspace and shows its limit, scope and audience and a VM controller per
   * template; View again closes it.
   * Interacts with: WorkspaceService.load, VmControllerStub.
   * Data: cyan, with two templates.
   */
  it('opens a workspace to its settings and template VMs', async () => {
    const { fixture, workspaceApi, user, container } = await renderWorkspaces();
    const cyan = row(container, 'cyan');
    const view = within(cyan).getByRole('button', { name: 'Expand to view workspace details and template VM controls.' });

    await user.click(view);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(workspaceApi.load).toHaveBeenCalledWith('ws-cyan');
    expect(within(cyan).getByLabelText('Template Limit')).toHaveValue(4);
    expect(within(cyan).getByLabelText('Template Scope')).toHaveValue('red');
    expect(within(cyan).getByLabelText('Audience')).toHaveValue('everyone');
    const vms = fixture.debugElement.queryAll(By.directive(VmControllerStub)).map((d) => d.componentInstance as VmControllerStub);
    expect(vms.map((v) => (v.template as Template).id)).toEqual(['t-1', 't-2']);
    expect(vms.map((v) => v.fullbleed)).toEqual([false, false]);
    expect(within(cyan).getByText('kali')).toBeInTheDocument();

    await user.click(view);
    expect(within(cyan).queryByLabelText('Template Limit')).not.toBeInTheDocument();
  });

  /**
   * Verifies: changing an opened workspace's setting saves it through the privileged update.
   * Interacts with: the settings fields' change events, WorkspaceService.privilegedUpdate.
   * Data: cyan's audience set to "red blue" and template limit to 8.
   */
  it('saves an edited workspace setting', async () => {
    const { fixture, workspaceApi, user, container } = await renderWorkspaces();
    const cyan = row(container, 'cyan');
    await user.click(within(cyan).getByRole('button', { name: 'Expand to view workspace details and template VM controls.' }));
    await fixture.whenStable();
    fixture.detectChanges();

    await user.clear(within(cyan).getByLabelText('Audience'));
    await user.type(within(cyan).getByLabelText('Audience'), 'red blue');
    await user.tab();
    expect(workspaceApi.privilegedUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'ws-cyan', audience: 'red blue' }));

    await user.clear(within(cyan).getByLabelText('Template Limit'));
    await user.type(within(cyan).getByLabelText('Template Limit'), '8');
    await user.tab();
    expect(workspaceApi.privilegedUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'ws-cyan', templateLimit: 8 }));
  });

  /**
   * Verifies: confirming Delete deletes the workspace, removes its row, closes it if opened and reloads.
   * Interacts with: real ConfirmButtonComponent, WorkspaceService.delete, WorkspaceService.list.
   * Data: red team, opened first.
   */
  it('deletes a workspace once confirmed', async () => {
    const { fixture, workspaceApi, user, container } = await renderWorkspaces();
    const red = row(container, 'red team');
    await user.click(within(red).getByRole('button', { name: 'Expand to view workspace details and template VM controls.' }));

    await user.click(within(red).getByRole('button', { name: 'Delete this workspace.' }));
    await user.click(within(red).getByRole('button', { name: 'Confirm' }));

    expect(workspaceApi.delete).toHaveBeenCalledWith('ws-red');
    expect(names(container)).toEqual(['Blue Team', 'cyan']);
    expect(screen.queryByLabelText('Template Limit')).not.toBeInTheDocument();

    await settle(fixture);
    expect(workspaceApi.list).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: download mode shows a checkbox per workspace and a Download button that stays disabled until
   * one is selected; Cancel leaves the mode.
   * Interacts with: the Download, Select and Cancel controls.
   * Data: three workspaces; red team selected.
   */
  it('selects workspaces for download', async () => {
    const { user, container } = await renderWorkspaces();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Select one or more workspaces to download as an export.' }));

    const download = screen.getByRole('button', { name: 'Select at least one workspace to download.' });
    expect(download).toBeDisabled();
    expect(download).toHaveTextContent('Download (0)');
    expect(screen.getAllByRole('checkbox', { name: 'Select this workspace for download.' })).toHaveLength(3);

    await user.click(within(row(container, 'red team')).getByRole('checkbox'));
    expect(download).toBeEnabled();
    expect(download).toHaveAccessibleName('Download the selected workspace exports.');
    expect(download).toHaveTextContent('Download (1)');

    await user.click(screen.getByRole('button', { name: 'Cancel download selection mode.' }));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  /**
   * Verifies: the select-all box selects every workspace on the page, and unchecking clears them.
   * Interacts with: the select-all checkbox.
   * Data: three workspaces.
   */
  it('selects every workspace with the select-all box', async () => {
    const { user } = await renderWorkspaces();
    await user.click(screen.getByRole('button', { name: 'Select one or more workspaces to download as an export.' }));
    const all = screen.getByRole('checkbox', { name: 'Select or deselect all workspaces on this page for download.' });

    await user.click(all);
    expect(screen.getByRole('button', { name: 'Download the selected workspace exports.' })).toHaveTextContent('Download (3)');
    screen.getAllByRole('checkbox', { name: 'Select this workspace for download.' }).forEach((c) => expect(c).toBeChecked());

    await user.click(all);
    expect(screen.getByRole('button', { name: 'Select at least one workspace to download.' })).toHaveTextContent('Download (0)');
  });

  /**
   * Verifies: downloading the selection asks for the selected ids and saves a dated zip from a blob URL,
   * then leaves download mode and reloads.
   * Interacts with: WorkspaceService.downloadWorkspaces, URL.createObjectURL (fakeObjectUrls), the anchor click.
   * Data: Blue Team and cyan selected; fake time 2026-07-04 09:05:06.
   */
  it('downloads the selected workspaces as a zip', async () => {
    vi.setSystemTime(new Date(2026, 6, 4, 9, 5, 6));
    const urls = fakeObjectUrls();
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
    const { fixture, workspaceApi, user, container } = await renderWorkspaces();
    await user.click(screen.getByRole('button', { name: 'Select one or more workspaces to download as an export.' }));
    await user.click(within(row(container, 'cyan')).getByRole('checkbox'));
    await user.click(within(row(container, 'Blue Team')).getByRole('checkbox'));

    await user.click(screen.getByRole('button', { name: 'Download the selected workspace exports.' }));

    expect(workspaceApi.downloadWorkspaces).toHaveBeenCalledWith(['ws-blue', 'ws-cyan']);
    expect(urls.createObjectURL).toHaveBeenCalledTimes(1);
    expect(clicked).toHaveLength(1);
    expect(clicked[0].href).toBe('blob:test/1');
    expect(clicked[0].download).toBe('20260704090506-workspaces.zip');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await settle(fixture);
    expect(workspaceApi.list).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: a failed download shows the error's status text and saves nothing.
   * Interacts with: WorkspaceService.downloadWorkspaces (fails), ngx-bootstrap alert.
   * Data: one workspace selected; a 500 Internal Server Error.
   */
  it('shows the status of a failed download', async () => {
    const urls = fakeObjectUrls();
    const { user, container } = await renderWorkspaces({
      download: () => throwError(() => new HttpErrorResponse({ status: 500, statusText: 'Internal Server Error' })),
    });
    await user.click(screen.getByRole('button', { name: 'Select one or more workspaces to download as an export.' }));
    await user.click(within(row(container, 'cyan')).getByRole('checkbox'));

    await user.click(screen.getByRole('button', { name: 'Download the selected workspace exports.' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Internal Server Error');
    expect(urls.createObjectURL).not.toHaveBeenCalled();
  });

  /**
   * Verifies: uploading a zip imports it, lists the API's results and reloads the list.
   * Interacts with: the zip file input, WorkspaceService.uploadWorkspaces, ngx-bootstrap alert.
   * Data: export.zip; the API reports two imported workspaces.
   */
  it('imports an uploaded zip and lists the results', async () => {
    const { fixture, workspaceApi, user, container } = await renderWorkspaces();
    const file = new File(['zip'], 'export.zip', { type: 'application/zip' });
    const input = container.querySelector('input[type=file]') as HTMLInputElement;

    await user.upload(input, file);
    fixture.detectChanges();

    expect(workspaceApi.uploadWorkspaces).toHaveBeenCalledTimes(1);
    expect(Array.from(workspaceApi.uploadWorkspaces.mock.calls[0][0])).toEqual([file]);
    const results = screen.getByRole('alert');
    expect(within(results).getByText('Upload Results:')).toBeInTheDocument();
    expect(within(results).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['imported red team', 'imported cyan']);
    expect(input.value).toBe('');
    await settle(fixture);
    expect(workspaceApi.list).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: a failed upload shows the server's message (an error name spaced into words), or the HTTP status when
   * there is none (an HTTP/2 reply has no reason phrase, which Angular reports as "OK"), and no Upload Results box.
   * Interacts with: the zip file input, WorkspaceService.uploadWorkspaces (fails), ngx-bootstrap alert.
   * Data: export.zip; a 400 with a message body, a 403 whose message is an error name, and a 413 with no body and
   * status text "OK".
   */
  it.each([
    [new HttpErrorResponse({ status: 400, statusText: 'Bad Request', error: { message: 'Invalid export' } }), 'Invalid export'],
    [new HttpErrorResponse({ status: 403, statusText: 'Forbidden', error: { message: 'ActionForbidden' } }), 'Action Forbidden'],
    [new HttpErrorResponse({ status: 413, statusText: 'OK' }), 'Upload failed (HTTP 413).'],
  ])('shows the reason for a failed upload: %#', async (failure, shown) => {
    const { workspaceApi, user, container } = await renderWorkspaces({ upload: () => throwError(() => failure) });
    const input = container.querySelector('input[type=file]') as HTMLInputElement;

    await user.upload(input, new File(['zip'], 'export.zip', { type: 'application/zip' }));
    await flush();

    expect(workspaceApi.uploadWorkspaces).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent(shown);
    expect(screen.queryByText('Upload Results:')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a failed upload clears the results of an earlier successful one and does not reload the list.
   * Interacts with: the zip file input, WorkspaceService.uploadWorkspaces (succeeds, then fails), WorkspaceService.list.
   * Data: a.zip imports "a"; b.zip fails with a 500.
   */
  it('clears earlier upload results when an upload fails', async () => {
    let call = 0;
    const { workspaceApi, user, container } = await renderWorkspaces({
      upload: () => (call++ === 0 ? of(['a']) : throwError(() => new HttpErrorResponse({ status: 500 }))),
    });
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    await user.upload(input, new File(['zip'], 'a.zip', { type: 'application/zip' }));
    // Past the list's 500 ms refresh debounce, so the success's reload is counted before the baseline.
    await vi.advanceTimersByTimeAsync(500);
    expect(screen.getByText('Upload Results:')).toBeInTheDocument();
    const listCalls = workspaceApi.list.mock.calls.length;

    await user.upload(input, new File(['zip'], 'b.zip', { type: 'application/zip' }));
    await vi.advanceTimersByTimeAsync(500);

    expect(screen.queryByText('Upload Results:')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Upload failed (HTTP 500).');
    expect(workspaceApi.list).toHaveBeenCalledTimes(listCalls);
  });

  /**
   * Verifies: favorites are pinned to the top; starring and unstarring call the API, and a failed favorite
   * unpins again.
   * Interacts with: WorkspaceService.workspaceFavorites$, favoriteWorkspace, unfavoriteWorkspace.
   * Data: red team is a favorite; cyan starred, then red team unstarred.
   */
  it('pins favorites and toggles them', async () => {
    const { workspaceApi, user, container } = await renderWorkspaces({ favorites: ['ws-red'] });
    expect(names(container)).toEqual(['red team', 'Blue Team', 'cyan']);
    expect(within(row(container, 'red team')).getByRole('button', { name: 'Unfavorite workspace' })).toBeInTheDocument();

    await user.click(within(row(container, 'cyan')).getByRole('button', { name: 'Favorite workspace' }));
    expect(workspaceApi.favoriteWorkspace).toHaveBeenCalledWith('ws-cyan');
    expect(names(container)).toEqual(['cyan', 'red team', 'Blue Team']);

    await user.click(within(row(container, 'red team')).getByRole('button', { name: 'Unfavorite workspace' }));
    expect(workspaceApi.unfavoriteWorkspace).toHaveBeenCalledWith('ws-red');
    expect(names(container)).toEqual(['cyan', 'Blue Team', 'red team']);
  });

  /**
   * Verifies: a failed favorite request unpins the workspace again.
   * Interacts with: WorkspaceService.favoriteWorkspace (fails).
   * Data: cyan starred; the request fails.
   */
  it('unpins the workspace when favoriting fails', async () => {
    const { fixture, user, container } = await renderWorkspaces({ favorite: () => throwError(() => new Error('500')) });

    await user.click(within(row(container, 'cyan')).getByRole('button', { name: 'Favorite workspace' }));
    fixture.detectChanges();

    expect(names(container)).toEqual(['Blue Team', 'cyan', 'red team']);
    expect(screen.queryByRole('button', { name: 'Unfavorite workspace' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: the name header sorts A to Z ignoring case and back; the activity header starts most recent first.
   * Interacts with: the sort headers.
   * Data: three workspaces with different last activity.
   */
  it('sorts by name and by last activity', async () => {
    const { user, container } = await renderWorkspaces();

    await user.click(screen.getByRole('button', { name: 'Sort by workspace name.' }));
    expect(names(container)).toEqual(['Blue Team', 'cyan', 'red team']);
    await user.click(screen.getByRole('button', { name: 'Sort by workspace name.' }));
    expect(names(container)).toEqual(['red team', 'cyan', 'Blue Team']);

    await user.click(screen.getByRole('button', { name: 'Sort by last activity date.' }));
    expect(names(container)).toEqual(['red team', 'cyan', 'Blue Team']);
    await user.click(screen.getByRole('button', { name: 'Sort by last activity date.' }));
    expect(names(container)).toEqual(['Blue Team', 'cyan', 'red team']);

    await user.click(screen.getByRole('button', { name: 'Sort by created date.' }));
    expect(names(container)).toEqual(['Blue Team', 'cyan', 'red team']);
  });

  /**
   * Verifies: the pagers get the page and its count, a pager's changed output loads that page, and the
   * list reloads every minute.
   * Interacts with: PagerStub inputs and changed output, WorkspaceService.list, the 60 s interval.
   * Data: three workspaces; the top pager emits 100.
   */
  it('pages through the list and reloads every minute', async () => {
    const { fixture, workspaceApi, searches } = await renderWorkspaces();
    const pagers = fixture.debugElement.queryAll(By.directive(PagerStub)).map((d) => d.componentInstance as PagerStub);
    expect(pagers.map((p) => [p.skip, p.take, p.count])).toEqual([[0, 100, 3], [0, 100, 3]]);

    pagers[0].changed.emit(100);
    await settle(fixture);
    expect(searches[1]).toEqual({ term: '', skip: 100, take: 100 });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(workspaceApi.list).toHaveBeenCalledTimes(3);
  });
});
