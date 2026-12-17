// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { By } from '@angular/platform-browser';
import { screen, waitForElementToBeRemoved, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, of, Subject, throwError } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { AdminService } from '../api/admin.service';
import { IsoDataFilter, IsoFile, IsoUsageReport, WorkspaceSummary } from '../api/gen/models';
import { WorkspaceService } from '../api/workspace.service';
import { GLOBAL_WORKSPACE_ID } from '../constants';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { ConfirmButtonComponent } from '../utility/confirm-button/confirm-button.component';
import { SpinnerComponent } from '../utility/spinner/spinner.component';
import { IsoSelectorComponent } from './iso-selector.component';

@Component({ selector: 'app-pager', template: '', standalone: false })
class PagerStubComponent {
  @Input() skip = 0;
  @Input() take = 0;
  @Input() count = 0;
  @Output() changed = new EventEmitter<number>();
}

// Projects its content so the workspace id the parent places inside stays in the DOM.
@Component({ selector: 'app-clipspan', template: '<ng-content></ng-content>', standalone: false })
class ClipspanStubComponent {}

const WS = 'ws-1';
const OTHER_WS = 'ws-2';
const GONE_WS = 'ws-gone';

function iso(path: string): IsoFile {
  return { path, display: path.split('/').pop() ?? path };
}

const noUsage: IsoUsageReport = { templates: [], activeGamespaces: [] };

describe('IsoSelectorComponent', () => {
  // The component debounces refreshes by 500 ms (rxjs asyncScheduler: setInterval and Date.now).
  // setTimeout stays real for user-event and the ngx-bootstrap modal transitions.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  interface RenderOptions {
    guid?: string;
    canDelete?: boolean;
    showWorkspaceContext?: boolean;
    collapsed?: boolean;
    files?: IsoFile[];
    adminFiles?: IsoFile[];
    workspaces?: WorkspaceSummary[];
    getIsos?: (id: string, filter: IsoDataFilter) => Observable<IsoFile[]>;
    checkIsoUsage?: (workspaceId: string, path: string) => Observable<IsoUsageReport>;
    deleteIso?: (workspaceId: string, path: string) => Observable<void>;
    added?: (file: IsoFile) => void;
  }

  async function renderSelector(options: RenderOptions = {}) {
    const {
      guid = WS,
      canDelete = false,
      showWorkspaceContext = false,
      files = [],
      adminFiles = [],
      workspaces = [],
    } = options;
    const workspaceApi = {
      getIsos: vi.fn(options.getIsos ?? ((_id: string, _filter: IsoDataFilter) => of(files.map((f) => ({ ...f }))))),
      checkIsoUsage: vi.fn(options.checkIsoUsage ?? (() => of(noUsage))),
      deleteIso: vi.fn(options.deleteIso ?? (() => of(undefined))),
      list: vi.fn(() => of(workspaces)),
    } satisfies ApiStub<WorkspaceService>;
    const adminApi = {
      getAllIsos: vi.fn(() => of(adminFiles.map((f) => ({ ...f })))),
    } satisfies ApiStub<AdminService>;
    const deleted = vi.fn<(file: IsoFile) => void>();
    const result = await renderComponent(IsoSelectorComponent, {
      imports: [FontAwesomeModule, ButtonsModule, TooltipModule],
      declarations: [ConfirmButtonComponent, SpinnerComponent, PagerStubComponent, ClipspanStubComponent],
      providers: [
        { provide: WorkspaceService, useValue: workspaceApi },
        { provide: AdminService, useValue: adminApi },
      ],
      componentInputs: {
        guid,
        canDelete,
        showWorkspaceContext,
        ...(options.collapsed === undefined ? {} : { collapsed: options.collapsed }),
      },
      on: { deleted, ...(options.added ? { added: options.added } : {}) },
    });
    const settle = async () => {
      await vi.advanceTimersByTimeAsync(500);
      result.fixture.detectChanges();
    };
    await settle();
    const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
    const row = (filename: string) => screen.getByText(filename).closest('tr') as HTMLElement;
    const pager = () =>
      result.fixture.debugElement.query(By.directive(PagerStubComponent)).componentInstance as PagerStubComponent;
    return { ...result, workspaceApi, adminApi, deleted, settle, rows, row, pager };
  }

  /**
   * Verifies: the workspace's ISOs load once for the guid with the Local filter on, and list sorted by
   * file name, with a Global badge on shared ISOs and no Workspace column.
   * Interacts with: WorkspaceService.getIsos, the refresh debounce, the app-pager child (stub).
   * Data: two workspace ISOs and one global ISO, out of order.
   */
  it('lists the workspace ISOs sorted by name', async () => {
    const { workspaceApi, adminApi, rows, row, pager } = await renderSelector({
      files: [iso(`${WS}/zeta.iso`), iso(`${GLOBAL_WORKSPACE_ID}/kali.iso`), iso('alpha.iso')],
    });

    expect(workspaceApi.getIsos).toHaveBeenCalledExactlyOnceWith(WS, { term: '', local: true, refresh: false });
    expect(adminApi.getAllIsos).not.toHaveBeenCalled();
    expect(rows().map((r) => r.querySelector('.iso-filename')!.textContent)).toEqual([
      'alpha.iso',
      'kali.iso',
      'zeta.iso',
    ]);
    expect(within(row('kali.iso')).getByText('Global')).toHaveClass('badge');
    expect(within(row('zeta.iso')).queryByText('Global')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Workspace/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Local/ })).toBeInTheDocument();
    expect({ skip: pager().skip, take: pager().take, count: pager().count }).toEqual({ skip: 0, take: 100, count: 3 });
  });

  /**
   * Verifies: the spinner shows while a load is pending, and no table is shown when the workspace has no
   * ISOs.
   * Interacts with: WorkspaceService.getIsos (pending, then empty), the real SpinnerComponent.
   * Data: a getIsos response held back, then an empty list.
   */
  it('shows the spinner while loading and no table when there are no ISOs', async () => {
    const response = new Subject<IsoFile[]>();
    const { container, fixture } = await renderSelector({ getIsos: () => response });

    expect(container.querySelector('app-spinner')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    response.next([]);
    fixture.detectChanges();

    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  /**
   * Verifies: Refresh reloads the list with refresh set, and a new guid reloads for that workspace.
   * Interacts with: WorkspaceService.getIsos, fixture.componentRef.setInput.
   * Data: guid ws-1, then Refresh, then guid ws-2.
   */
  it('reloads on Refresh and when the workspace changes', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { workspaceApi, fixture, settle } = await renderSelector({ files: [iso(`${WS}/a.iso`)] });

    await user.click(screen.getByRole('button', { name: /Refresh/ }));
    await settle();
    fixture.componentRef.setInput('guid', OTHER_WS);
    fixture.detectChanges();
    await settle();

    expect(workspaceApi.getIsos.mock.calls).toEqual([
      [WS, { term: '', local: true, refresh: false }],
      [WS, { term: '', local: true, refresh: true }],
      [OTHER_WS, { term: '', local: true, refresh: false }],
    ]);
  });

  /**
   * Verifies: typing a search term reloads once after the debounce with the term, and keeps only the
   * file names that contain it, ignoring case.
   * Interacts with: the search input, WorkspaceService.getIsos.
   * Data: three files; the term 'KAL'.
   */
  it('filters by the search term after the debounce', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { workspaceApi, rows, settle } = await renderSelector({
      files: [iso(`${WS}/kali-2026.iso`), iso(`${WS}/ubuntu.iso`), iso(`${WS}/Kali-tools.iso`)],
    });

    await user.type(screen.getByPlaceholderText('search'), 'KAL');
    await settle();

    expect(workspaceApi.getIsos).toHaveBeenCalledTimes(2);
    expect(workspaceApi.getIsos).toHaveBeenLastCalledWith(WS, { term: 'KAL', local: true, refresh: false });
    expect(rows().map((r) => r.querySelector('.iso-filename')!.textContent)).toEqual([
      'kali-2026.iso',
      'Kali-tools.iso',
    ]);
  });

  /**
   * Verifies: turning the Local filter off reloads the workspace ISOs with local false.
   * Interacts with: the btnCheckbox toggle, WorkspaceService.getIsos.
   * Data: one file; Local clicked once.
   */
  it('reloads without the local filter when Local is turned off', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { workspaceApi, settle } = await renderSelector({ files: [iso(`${WS}/a.iso`)] });

    const local = screen.getByRole('button', { name: /Local/ });
    expect(local).toHaveClass('active');
    await user.click(local);
    await settle();

    expect(local).not.toHaveClass('active');
    expect(workspaceApi.getIsos).toHaveBeenLastCalledWith(WS, { term: '', local: false, refresh: false });
  });

  /**
   * Verifies: Name sorts ascending, then descending on a second click.
   * Interacts with: the Name sort header.
   * Data: three files.
   */
  it('toggles the name sort direction', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { rows } = await renderSelector({
      files: [iso(`${WS}/b.iso`), iso(`${WS}/c.iso`), iso(`${WS}/a.iso`)],
    });
    const names = () => rows().map((r) => r.querySelector('.iso-filename')!.textContent);

    await user.click(screen.getByRole('button', { name: 'Name' }));

    expect(names()).toEqual(['c.iso', 'b.iso', 'a.iso']);
    expect(screen.getByRole('button', { name: 'Name' }).querySelector('svg')).toHaveAttribute('data-icon', 'sort-down');

    await user.click(screen.getByRole('button', { name: 'Name' }));
    expect(names()).toEqual(['a.iso', 'b.iso', 'c.iso']);
    expect(screen.getByRole('button', { name: 'Name' }).querySelector('svg')).toHaveAttribute('data-icon', 'sort-up');
  });

  /**
   * Verifies: the pager pages through the list 100 files at a time.
   * Interacts with: the app-pager child (stub) and its changed output.
   * Data: 101 files; the pager emits 100.
   */
  it('shows the next page when the pager changes', async () => {
    const files = Array.from({ length: 101 }, (_, i) => iso(`${WS}/file-${String(i).padStart(3, '0')}.iso`));
    const { rows, pager, fixture } = await renderSelector({ files });
    expect(rows()).toHaveLength(100);

    pager().changed.emit(100);
    fixture.detectChanges();

    expect(rows().map((r) => r.querySelector('.iso-filename')!.textContent)).toEqual(['file-100.iso']);
    expect({ skip: pager().skip, count: pager().count }).toEqual({ skip: 100, count: 1 });
  });

  /**
   * Verifies: with exactly one full page, paging forward hides the table and its pagers, so there is no
   * way back to the first page short of Refresh (current behavior).
   * Interacts with: the app-pager child (stub) and its changed output.
   * Data: exactly 100 files; the pager emits 100.
   */
  it('hides the table and pager after paging past a full last page (current behavior)', async () => {
    const files = Array.from({ length: 100 }, (_, i) => iso(`${WS}/file-${String(i).padStart(3, '0')}.iso`));
    const { pager, fixture } = await renderSelector({ files });
    expect(pager().count).toBe(100);

    pager().changed.emit(100);
    fixture.detectChanges();

    // Current behavior.
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(fixture.debugElement.query(By.directive(PagerStubComponent))).toBeNull();
  });

  /**
   * Verifies: Select is offered only when a parent listens to `added`, and emits the chosen file.
   * Interacts with: the added output.
   * Data: one file; rendered with an added listener.
   */
  it('emits the selected file when the parent listens for selections', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const added = vi.fn<(file: IsoFile) => void>();
    await renderSelector({ files: [iso(`${WS}/a.iso`)], added });

    await user.click(screen.getByRole('button', { name: 'Select' }));

    expect(added).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ path: `${WS}/a.iso`, filename: 'a.iso', workspaceId: WS, isGlobal: false }),
    );
  });

  /**
   * Verifies: without an `added` listener there is no Select button.
   * Interacts with: the added output's observers.
   * Data: one file; no added listener.
   */
  it('offers no Select button when nothing listens for selections', async () => {
    await renderSelector({ files: [iso(`${WS}/a.iso`)] });

    expect(screen.getByText('a.iso')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select' })).not.toBeInTheDocument();
  });

  describe('delete permission', () => {
    /**
     * Verifies: with canDelete, a workspace's own ISO has a Delete control.
     * Interacts with: the canDelete input, the real ConfirmButtonComponent.
     * Data: canDelete true; a workspace ISO, workspace view.
     */
    it('shows Delete for a workspace ISO when deletion is allowed', async () => {
      const { row } = await renderSelector({ canDelete: true, files: [iso(`${WS}/tools.iso`)] });

      expect(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' })).toBeEnabled();
    });

    /**
     * Verifies: without canDelete, no ISO has a Delete control.
     * Interacts with: the canDelete input.
     * Data: canDelete false; the same workspace ISO, workspace view.
     */
    it('hides Delete when deletion is not allowed', async () => {
      const { row } = await renderSelector({ canDelete: false, files: [iso(`${WS}/tools.iso`)] });

      expect(row('tools.iso')).toBeInTheDocument();
      expect(within(row('tools.iso')).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
    });

    /**
     * Verifies: in a workspace view, a global ISO has no Delete control even with canDelete, while the
     * workspace's own ISO beside it does.
     * Interacts with: the canDelete and showWorkspaceContext inputs.
     * Data: canDelete true, showWorkspaceContext false; one global and one workspace ISO.
     */
    it('hides Delete for a global ISO in a workspace view', async () => {
      const { row } = await renderSelector({
        canDelete: true,
        files: [iso(`${GLOBAL_WORKSPACE_ID}/kali.iso`), iso(`${WS}/tools.iso`)],
      });

      expect(within(row('kali.iso')).getByText('Global')).toBeInTheDocument();
      expect(within(row('kali.iso')).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
      expect(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' })).toBeInTheDocument();
    });

    /**
     * Verifies: in the admin (workspace context) view, a global ISO has a Delete control.
     * Interacts with: the canDelete and showWorkspaceContext inputs, AdminService.getAllIsos.
     * Data: canDelete true, showWorkspaceContext true; one global ISO.
     */
    it('shows Delete for a global ISO in the workspace-context view', async () => {
      const { row } = await renderSelector({
        canDelete: true,
        showWorkspaceContext: true,
        adminFiles: [iso(`${GLOBAL_WORKSPACE_ID}/kali.iso`)],
      });

      expect(within(row('kali.iso')).getByRole('button', { name: 'Delete kali.iso' })).toBeInTheDocument();
    });

    /**
     * Verifies: the in-progress Delete indicator disappears when canDelete is withdrawn during a delete.
     * Interacts with: the canDelete input, WorkspaceService.checkIsoUsage and deleteIso (pending).
     * Data: canDelete true; delete confirmed with deleteIso still pending; then canDelete false.
     */
    it('hides the pending delete indicator when deletion is no longer allowed', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const pending = new Subject<void>();
      const { row, fixture } = await renderSelector({
        canDelete: true,
        files: [iso(`${WS}/tools.iso`)],
        deleteIso: () => pending,
      });

      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' }));
      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Confirm' }));
      expect(within(row('tools.iso')).getByRole('button', { name: 'Delete' })).toBeDisabled();

      fixture.componentRef.setInput('canDelete', false);
      fixture.detectChanges();

      expect(within(row('tools.iso')).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
    });

    /**
     * Verifies: the in-progress Delete indicator of a global ISO disappears when the view leaves the
     * workspace context during the delete.
     * Interacts with: the showWorkspaceContext input, WorkspaceService.deleteIso (pending).
     * Data: canDelete and showWorkspaceContext true; a global ISO being deleted; then showWorkspaceContext false.
     */
    it('hides the pending delete indicator of a global ISO outside the workspace context', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const pending = new Subject<void>();
      const { row, fixture } = await renderSelector({
        canDelete: true,
        showWorkspaceContext: true,
        adminFiles: [iso(`${GLOBAL_WORKSPACE_ID}/kali.iso`)],
        deleteIso: () => pending,
      });

      await user.click(within(row('kali.iso')).getByRole('button', { name: 'Delete kali.iso' }));
      await user.click(within(row('kali.iso')).getByRole('button', { name: 'Confirm' }));
      expect(within(row('kali.iso')).getByRole('button', { name: 'Delete' })).toBeDisabled();

      fixture.componentRef.setInput('showWorkspaceContext', false);
      fixture.detectChanges();

      expect(within(row('kali.iso')).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
    });
  });

  describe('deleting', () => {
    /**
     * Verifies: a confirmed delete of an unused ISO checks its usage, deletes it from its own workspace,
     * reloads the list with refresh set and emits `deleted`; a spinner button shows meanwhile.
     * Interacts with: WorkspaceService.checkIsoUsage, deleteIso and getIsos, the deleted output.
     * Data: canDelete true; usage report empty; deleteIso pending, then completing.
     */
    it('deletes an unused ISO after confirmation', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const pending = new Subject<void>();
      const { row, workspaceApi, deleted, settle, fixture } = await renderSelector({
        canDelete: true,
        files: [iso(`${WS}/tools.iso`)],
        deleteIso: () => pending,
      });

      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' }));
      expect(workspaceApi.checkIsoUsage).not.toHaveBeenCalled();
      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Confirm' }));

      expect(workspaceApi.checkIsoUsage).toHaveBeenCalledExactlyOnceWith(WS, `${WS}/tools.iso`);
      expect(workspaceApi.deleteIso).toHaveBeenCalledExactlyOnceWith(WS, `${WS}/tools.iso`);
      const spinning = within(row('tools.iso')).getByRole('button', { name: 'Delete' });
      expect(spinning).toBeDisabled();
      expect(spinning.querySelector('svg')).toHaveAttribute('data-icon', 'circle-notch');

      pending.next();
      pending.complete();
      fixture.detectChanges();
      expect(deleted).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ path: `${WS}/tools.iso` }));
      await settle();
      expect(workspaceApi.getIsos).toHaveBeenLastCalledWith(WS, { term: '', local: true, refresh: true });
    });

    /**
     * Verifies: Cancel on the confirm button deletes nothing.
     * Interacts with: the real ConfirmButtonComponent, WorkspaceService.checkIsoUsage.
     * Data: canDelete true; Delete then Cancel.
     */
    it('does nothing when the delete is cancelled', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { row, workspaceApi, deleted } = await renderSelector({ canDelete: true, files: [iso(`${WS}/tools.iso`)] });

      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' }));
      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Cancel' }));

      expect(workspaceApi.checkIsoUsage).not.toHaveBeenCalled();
      expect(workspaceApi.deleteIso).not.toHaveBeenCalled();
      expect(deleted).not.toHaveBeenCalled();
    });

    /**
     * Verifies: an ISO used by templates opens a dialog listing them with a broken-reference warning, and
     * Delete Anyway deletes it and closes the dialog.
     * Interacts with: WorkspaceService.checkIsoUsage and deleteIso, the real ModalService over BsModalService.
     * Data: usage report with one template and no active gamespaces.
     */
    it('lists the templates using an ISO and deletes it on Delete Anyway', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { row, workspaceApi, deleted } = await renderSelector({
        canDelete: true,
        files: [iso(`${WS}/tools.iso`)],
        checkIsoUsage: () =>
          of({ templates: [{ id: 't1', name: 'Kali VM', workspaceName: 'Web Lab' }], activeGamespaces: [] }),
      });

      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' }));
      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Confirm' }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('heading', { name: 'Delete ISO' })).toBeInTheDocument();
      expect(within(dialog).getByText('tools.iso')).toBeInTheDocument();
      expect(within(dialog).getByRole('listitem')).toHaveTextContent('Kali VM (Web Lab)');
      expect(within(dialog).getByText(/broken ISO reference/)).toBeInTheDocument();
      expect(workspaceApi.deleteIso).not.toHaveBeenCalled();

      await user.click(within(dialog).getByRole('button', { name: 'Delete Anyway' }));

      expect(workspaceApi.deleteIso).toHaveBeenCalledExactlyOnceWith(WS, `${WS}/tools.iso`);
      expect(deleted).toHaveBeenCalledTimes(1);
      await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));
    });

    /**
     * Verifies: an ISO used by an active gamespace cannot be deleted: the dialog lists the gamespace,
     * offers only Close, and closing it deletes nothing.
     * Interacts with: WorkspaceService.checkIsoUsage, the real ModalService.
     * Data: usage report with one template and one active gamespace.
     */
    it('blocks deleting an ISO an active gamespace is using', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { row, workspaceApi, deleted } = await renderSelector({
        canDelete: true,
        files: [iso(`${WS}/tools.iso`)],
        checkIsoUsage: () =>
          of({
            templates: [{ id: 't1', name: 'Kali VM', workspaceName: 'Web Lab' }],
            activeGamespaces: [{ id: 'g1', name: 'Player One Session' }],
          }),
      });

      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' }));
      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Confirm' }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Player One Session')).toBeInTheDocument();
      expect(within(dialog).getByText(/cannot be deleted while active gamespaces/)).toBeInTheDocument();
      expect(within(dialog).queryByText(/broken ISO reference/)).not.toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: 'Delete Anyway' })).not.toBeInTheDocument();

      await user.click(within(dialog).getByRole('button', { name: 'Close' }));
      await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));

      expect(workspaceApi.deleteIso).not.toHaveBeenCalled();
      expect(deleted).not.toHaveBeenCalled();
      expect(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' })).toBeEnabled();
    });

    /**
     * Verifies: the dialog's close (x) button cancels the delete.
     * Interacts with: the real ModalService, WorkspaceService.deleteIso.
     * Data: usage report with one template; the header close button clicked.
     */
    it('cancels from the dialog close button', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { row, workspaceApi } = await renderSelector({
        canDelete: true,
        files: [iso(`${WS}/tools.iso`)],
        checkIsoUsage: () =>
          of({ templates: [{ id: 't1', name: 'Kali VM', workspaceName: 'Web Lab' }], activeGamespaces: [] }),
      });

      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' }));
      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Confirm' }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: '×' }));
      await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));

      expect(workspaceApi.deleteIso).not.toHaveBeenCalled();
    });

    /**
     * Verifies: when the usage check fails, the delete is aborted with a dismissible message.
     * Interacts with: WorkspaceService.checkIsoUsage (errors), deleteIso.
     * Data: checkIsoUsage fails with a 500; the message dismissed.
     */
    it('aborts the delete when the usage check fails', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { row, workspaceApi, container } = await renderSelector({
        canDelete: true,
        files: [iso(`${WS}/tools.iso`)],
        checkIsoUsage: () => throwError(() => new Error('500')),
      });

      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' }));
      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Confirm' }));

      const alert = container.querySelector('.alert-danger') as HTMLElement;
      expect(alert).toHaveTextContent('Unable to verify ISO usage. Delete aborted.');
      expect(workspaceApi.deleteIso).not.toHaveBeenCalled();
      expect(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' })).toBeEnabled();

      await user.click(within(alert).getByRole('button', { name: '×' }));
      expect(container.querySelector('.alert-danger')).not.toBeInTheDocument();
    });

    /**
     * Verifies: a failed delete shows the API's message, taken from a string body, a body message, the
     * error message, or a fallback, and leaves the Delete control usable.
     * Interacts with: WorkspaceService.deleteIso (errors), the deleted output.
     * Data: one error shape per row.
     */
    it.each([
      ['a string body', { error: 'IsoInUse' }, 'IsoInUse'],
      ['a body message', { error: { message: 'Forbidden' } }, 'Forbidden'],
      ['an error message', { message: 'Http failure response' }, 'Http failure response'],
      ['nothing usable', {}, 'Failed to delete ISO'],
    ])('shows the delete failure from %s', async (_shape, failure, message) => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { row, deleted, container } = await renderSelector({
        canDelete: true,
        files: [iso(`${WS}/tools.iso`)],
        deleteIso: () => throwError(() => failure),
      });

      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' }));
      await user.click(within(row('tools.iso')).getByRole('button', { name: 'Confirm' }));

      expect(container.querySelector('.alert-danger')).toHaveTextContent(message);
      expect(deleted).not.toHaveBeenCalled();
      expect(within(row('tools.iso')).getByRole('button', { name: 'Delete tools.iso' })).toBeEnabled();
    });
  });

  describe('workspace context (admin view)', () => {
    /**
     * Verifies: the admin view loads every ISO from the admin endpoint, shows only global ISOs while
     * Global Only is on, and never calls the workspace endpoint.
     * Interacts with: AdminService.getAllIsos, WorkspaceService.getIsos and list.
     * Data: one global ISO and one workspace ISO; Global Only on (the default).
     */
    it('shows only global ISOs while Global Only is on', async () => {
      const { adminApi, workspaceApi, rows } = await renderSelector({
        showWorkspaceContext: true,
        adminFiles: [iso(`${GLOBAL_WORKSPACE_ID}/kali.iso`), iso(`${OTHER_WS}/tools.iso`)],
      });

      expect(adminApi.getAllIsos).toHaveBeenCalledTimes(1);
      expect(workspaceApi.getIsos).not.toHaveBeenCalled();
      expect(workspaceApi.list).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /Global Only/ })).toHaveClass('active');
      expect(rows()).toHaveLength(1);
      expect(within(rows()[0]).getByText('kali.iso')).toBeInTheDocument();
      expect(within(rows()[0]).getByText('Global')).toBeInTheDocument();
    });

    /**
     * Verifies: with Global Only off, every ISO lists with its workspace name and id (or '(deleted)' for
     * a workspace that no longer exists), names are fetched once, and the admin list is reused from cache.
     * Interacts with: AdminService.getAllIsos, WorkspaceService.list, the Global Only toggle.
     * Data: a global ISO, an ISO of ws-2 (named 'Blue Team Lab'), an ISO of a deleted workspace.
     */
    it('lists every ISO with its workspace when Global Only is off', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { adminApi, workspaceApi, row, settle } = await renderSelector({
        showWorkspaceContext: true,
        adminFiles: [
          iso(`${GLOBAL_WORKSPACE_ID}/kali.iso`),
          iso(`${OTHER_WS}/tools.iso`),
          iso(`${GONE_WS}/old.iso`),
        ],
        workspaces: [
          {
            id: OTHER_WS,
            name: 'Blue Team Lab',
            slug: '',
            description: '',
            author: '',
            audience: '',
            whenCreated: '',
            lastActivity: '',
          },
        ],
      });

      await user.click(screen.getByRole('button', { name: /Global Only/ }));
      await settle();

      expect(adminApi.getAllIsos).toHaveBeenCalledTimes(1);
      expect(workspaceApi.list).toHaveBeenCalledExactlyOnceWith({ term: '', take: 0, skip: 0 });
      const cell = (name: string) => row(name).querySelector('.workspace-cell') as HTMLElement;
      expect(cell('kali.iso')).toHaveTextContent('Global');
      expect(cell('tools.iso')).toHaveTextContent(`Blue Team Lab ${OTHER_WS}`);
      expect(within(cell('old.iso')).getByText('(deleted)')).toHaveClass('badge');
      expect(cell('old.iso')).toHaveTextContent(GONE_WS);

      await user.click(screen.getByRole('button', { name: /Refresh/ }));
      await settle();
      expect(adminApi.getAllIsos).toHaveBeenCalledTimes(2);
      expect(workspaceApi.list).toHaveBeenCalledTimes(1);
    });

    /**
     * Verifies: the Workspace column sorts by workspace name (Global, then by name), and flips on a
     * second click.
     * Interacts with: the Workspace sort header.
     * Data: Global Only off; ISOs in 'Blue Team Lab', 'Alpha Lab' and Global.
     */
    it('sorts by workspace', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const ws = (id: string, name: string): WorkspaceSummary => ({
        id,
        name,
        slug: '',
        description: '',
        author: '',
        audience: '',
        whenCreated: '',
        lastActivity: '',
      });
      const { rows, settle } = await renderSelector({
        showWorkspaceContext: true,
        adminFiles: [iso(`${OTHER_WS}/a.iso`), iso(`ws-3/b.iso`), iso(`${GLOBAL_WORKSPACE_ID}/c.iso`)],
        workspaces: [ws(OTHER_WS, 'Blue Team Lab'), ws('ws-3', 'Alpha Lab')],
      });
      await user.click(screen.getByRole('button', { name: /Global Only/ }));
      await settle();
      const names = () => rows().map((r) => r.querySelector('.iso-filename')!.textContent);

      await user.click(screen.getByRole('button', { name: 'Workspace' }));
      expect(names()).toEqual(['b.iso', 'a.iso', 'c.iso']);

      await user.click(screen.getByRole('button', { name: 'Workspace' }));
      expect(names()).toEqual(['c.iso', 'a.iso', 'b.iso']);
    });

    /**
     * Verifies: a failed load shows an empty list with a message, and the next refresh loads again and
     * clears the message.
     * Interacts with: AdminService.getAllIsos (errors once), the Refresh button.
     * Data: getAllIsos fails with a 403, then returns one global ISO; Refresh clicked after the failure.
     */
    it('shows a failed load and loads again on refresh', async () => {
      const workspaceApi = { getIsos: vi.fn(() => of<IsoFile[]>([])) } satisfies ApiStub<WorkspaceService>;
      const adminApi = {
        getAllIsos: vi
          .fn<() => Observable<IsoFile[]>>()
          .mockReturnValueOnce(throwError(() => new Error('403')))
          .mockReturnValue(of([iso(`${GLOBAL_WORKSPACE_ID}/tools.iso`)])),
      } satisfies ApiStub<AdminService>;
      const { fixture, container } = await renderComponent(IsoSelectorComponent, {
        imports: [FontAwesomeModule, ButtonsModule, TooltipModule],
        declarations: [ConfirmButtonComponent, SpinnerComponent, PagerStubComponent, ClipspanStubComponent],
        providers: [
          { provide: WorkspaceService, useValue: workspaceApi },
          { provide: AdminService, useValue: adminApi },
        ],
        componentInputs: { guid: WS, showWorkspaceContext: true },
      });
      await vi.advanceTimersByTimeAsync(500);
      fixture.detectChanges();

      expect(adminApi.getAllIsos).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
      expect(screen.getByText('The ISO list could not be loaded.')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /Refresh/ }));
      await vi.advanceTimersByTimeAsync(500);
      fixture.detectChanges();

      expect(adminApi.getAllIsos).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('table')).toHaveTextContent('tools.iso');
      expect(screen.queryByText('The ISO list could not be loaded.')).not.toBeInTheDocument();
    });
  });
});
