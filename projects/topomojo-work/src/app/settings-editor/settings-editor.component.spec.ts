// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, Input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Router } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertModule } from 'ngx-bootstrap/alert';
import { ChangedWorkspace, JoinCode, Workspace, Worker } from '../api/gen/models';
import { WorkspaceService } from '../api/workspace.service';
import { ClipboardService } from '../clipboard.service';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { captureUnhandledRxErrors } from '../test-utils/unhandled-rx-errors';
import { ConfirmButtonComponent } from '../utility/confirm-button/confirm-button.component';
import { SettingsEditorComponent } from './settings-editor.component';

@Component({ selector: 'app-error-div', template: '', standalone: false })
class ErrorDivStubComponent {
  @Input() errors: unknown[] = [];
}

function worker(subjectId: string, subjectName: string, canManage = false): Worker {
  return { workspaceId: 'ws-1', subjectId, subjectName, canManage, canEdit: true };
}

function workspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: 'ws-1',
    name: 'Web Exploits Lab',
    description: 'Intro web lab',
    tags: 'web c01',
    author: 'Ada',
    audience: '',
    templateScope: '',
    durationMinutes: 45,
    workers: [worker('u-1', 'Ada Lovelace', true), worker('u-2', 'Grace Hopper')],
    stats: { id: 'ws-1', activeGamespaceCount: 0, launchCount: 7, lastActivity: '2026-12-01' },
    ...overrides,
  };
}

describe('SettingsEditorComponent', () => {
  // The janitor alert closes itself after 10 s (setTimeout) and the invite icon resets after 4 s (rxjs
  // timer: setInterval and Date). user-event advances the fake clock for its own delays.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  interface RenderOptions {
    workspace?: Workspace;
    update?: (model: ChangedWorkspace) => Observable<unknown>;
    generateInvitation?: (id: string) => Observable<JoinCode>;
    deleteWorker?: (w: Worker) => Observable<unknown>;
    clone?: (id: string) => Observable<Workspace>;
    delete?: (id: string) => Observable<unknown>;
  }

  async function renderEditor(options: RenderOptions = {}) {
    const ws = options.workspace ?? workspace();
    const workspaceApi = {
      update: vi.fn(options.update ?? ((_m: ChangedWorkspace) => of(null))),
      generateInvitation: vi.fn(options.generateInvitation ?? ((id: string) => of({ id, code: 'join-code-1' }))),
      deleteWorker: vi.fn(options.deleteWorker ?? ((_w: Worker) => of(null))),
      clone: vi.fn(options.clone ?? ((_id: string) => of(workspace({ id: 'ws-copy' })))),
      delete: vi.fn(options.delete ?? ((_id: string) => of(null))),
    } satisfies ApiStub<WorkspaceService>;
    const clipboard = { copyToClipboard: vi.fn<(text: string) => void>() } satisfies Pick<
      ClipboardService,
      'copyToClipboard'
    >;
    const result = await renderComponent(SettingsEditorComponent, {
      imports: [FontAwesomeModule, AlertModule],
      declarations: [ConfirmButtonComponent, ErrorDivStubComponent],
      providers: [
        { provide: WorkspaceService, useValue: workspaceApi },
        { provide: ClipboardService, useValue: clipboard },
      ],
      componentInputs: { workspace: ws },
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const errorDiv = () =>
      result.fixture.debugElement.query(By.directive(ErrorDivStubComponent)).componentInstance as ErrorDivStubComponent;
    const collaborator = (name: string) => screen.getByText(name).parentElement as HTMLElement;
    /** Replaces a field's text and leaves it, which is when the form (updateOn: 'blur') saves. */
    const edit = async (label: string, text: string) => {
      const field = screen.getByLabelText(label);
      await user.clear(field);
      if (text) {
        await user.type(field, text);
      }
      await user.tab();
    };
    return { ...result, ws, workspaceApi, clipboard, navigate, user, errorDiv, collaborator, edit };
  }

  /**
   * Verifies: the form shows the workspace's settings, its launch count and last activity, and the
   * janitor warning.
   * Interacts with: the workspace input (form reset), the real ngx-bootstrap alert.
   * Data: a workspace with every setting filled in and two collaborators.
   */
  it('shows the workspace settings and stats', async () => {
    await renderEditor();

    expect(screen.getByLabelText('Title')).toHaveValue('Web Exploits Lab');
    expect(screen.getByLabelText('Description')).toHaveValue('Intro web lab');
    expect(screen.getByLabelText('Tags')).toHaveValue('web c01');
    expect(screen.getByLabelText('Authorship')).toHaveValue('Ada');
    expect(screen.getByLabelText('Audience')).toHaveValue('');
    expect(screen.getByLabelText('Duration')).toHaveValue(45);
    expect(screen.getByText('Launch Count:').parentElement).toHaveTextContent('Launch Count: 7');
    expect(screen.getByText('Last Activity:').parentElement).toHaveTextContent('Last Activity: 2026-12-01');
    expect(screen.getByRole('alert')).toHaveTextContent('Inactive workspaces may be deleted by the janitor.');
  });

  /**
   * Verifies: the janitor warning can be dismissed with its close button.
   * Interacts with: the real ngx-bootstrap alert (dismissible).
   * Data: the close button clicked.
   */
  it('dismisses the janitor warning', async () => {
    const { user } = await renderEditor();

    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: /Close/ }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  /**
   * Verifies: the janitor warning closes by itself after 10 seconds.
   * Interacts with: the real ngx-bootstrap alert (dismissOnTimeout).
   * Data: the clock advanced 9.9 s, then 10 s.
   */
  it('closes the janitor warning after ten seconds', async () => {
    const { fixture } = await renderEditor();

    await vi.advanceTimersByTimeAsync(9900);
    fixture.detectChanges();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(100);
    fixture.detectChanges();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  /**
   * Verifies: leaving an edited field saves every setting (duration as a number) and updates the
   * workspace object the editor was given, so the page header follows.
   * Interacts with: the reactive form (updateOn blur), WorkspaceService.update.
   * Data: the title changed to 'Web Lab 2' and the duration to 90.
   */
  it('saves the settings when an edited field loses focus', async () => {
    const { workspaceApi, edit, ws } = await renderEditor();

    await edit('Title', 'Web Lab 2');

    expect(workspaceApi.update).toHaveBeenCalledExactlyOnceWith({
      id: 'ws-1',
      name: 'Web Lab 2',
      description: 'Intro web lab',
      tags: 'web c01',
      author: 'Ada',
      audience: '',
      durationMinutes: 45,
    });
    expect(ws.name).toBe('Web Lab 2');

    await edit('Duration', '90');
    expect(workspaceApi.update).toHaveBeenLastCalledWith(expect.objectContaining({ durationMinutes: 90 }));
    expect(ws.durationMinutes).toBe(90);
  });

  /**
   * Verifies: an audience saves like any other setting (it is what publishes the workspace for play).
   * Interacts with: the Audience field, WorkspaceService.update.
   * Data: audience 'everyone'.
   */
  it('saves the audience', async () => {
    const { workspaceApi, edit, ws } = await renderEditor();

    await edit('Audience', 'everyone');

    expect(workspaceApi.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ audience: 'everyone' }));
    expect(ws.audience).toBe('everyone');
  });

  /**
   * Verifies: a blank title or a negative duration is not saved; an empty duration saves as 0.
   * Interacts with: the form validators, WorkspaceService.update.
   * Data: title cleared; then title restored and duration -5; then duration cleared.
   */
  it('saves only valid settings', async () => {
    const { workspaceApi, edit } = await renderEditor();

    await edit('Title', '');
    expect(workspaceApi.update).not.toHaveBeenCalled();

    await edit('Title', 'Web Exploits Lab');
    workspaceApi.update.mockClear();
    await edit('Duration', '-5');
    expect(workspaceApi.update).not.toHaveBeenCalled();

    await edit('Duration', '');
    expect(workspaceApi.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ durationMinutes: 0 }));
  });

  /**
   * Verifies: leaving a field without changing it saves nothing, and a new workspace input resets the
   * form without saving.
   * Interacts with: the form's dirty check, the workspace input (setInput).
   * Data: focus moved through Title unchanged; then a workspace named 'Blue Team Lab'.
   */
  it('does not save untouched fields or a newly loaded workspace', async () => {
    const { workspaceApi, user, fixture } = await renderEditor();

    await user.click(screen.getByLabelText('Title'));
    await user.tab();
    fixture.componentRef.setInput('workspace', workspace({ id: 'ws-2', name: 'Blue Team Lab' }));
    fixture.detectChanges();

    expect(screen.getByLabelText('Title')).toHaveValue('Blue Team Lab');
    expect(workspaceApi.update).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a failed save goes to the error list and leaves the workspace unchanged, and the next edit
   * still saves.
   * Interacts with: WorkspaceService.update (errors once), app-error-div (stub).
   * Data: the first update fails with a 403; then the tags are edited.
   */
  it('lists a failed save and saves the next edit', async () => {
    const failure = { error: { message: 'ActionForbidden' } };
    let calls = 0;
    const { workspaceApi, edit, errorDiv, fixture, ws } = await renderEditor({
      update: () => (calls++ === 0 ? throwError(() => failure) : of(null)),
    });

    await edit('Title', 'Web Lab 2');
    fixture.detectChanges();
    expect(errorDiv().errors).toEqual([failure]);
    expect(ws.name).toBe('Web Exploits Lab');

    await edit('Tags', 'web');
    expect(workspaceApi.update).toHaveBeenCalledTimes(2);
    expect(workspaceApi.update).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Web Lab 2', tags: 'web' }));
    expect(ws.tags).toBe('web');
    expect(errorDiv().errors).toEqual([failure]);
  });

  /**
   * Verifies: collaborators are listed by name with a Remove control; with none, a dash shows.
   * Interacts with: the workspace's workers.
   * Data: two workers; then a workspace without workers.
   */
  it('lists the collaborators', async () => {
    const { collaborator, fixture } = await renderEditor();

    expect(within(collaborator('Ada Lovelace')).getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    expect(within(collaborator('Grace Hopper')).getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    expect(screen.queryByText(/none/)).not.toBeInTheDocument();

    fixture.componentRef.setInput('workspace', workspace({ workers: [] }));
    fixture.detectChanges();
    expect(screen.getByText('— none')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: Remove, once confirmed, removes the collaborator on the server and from the list.
   * Interacts with: the real ConfirmButtonComponent, WorkspaceService.deleteWorker.
   * Data: two workers; Grace Hopper removed.
   */
  it('removes a collaborator after confirmation', async () => {
    const { workspaceApi, user, collaborator } = await renderEditor();

    await user.click(within(collaborator('Grace Hopper')).getByRole('button', { name: 'Remove' }));
    await user.click(within(collaborator('Grace Hopper')).getByRole('button', { name: 'Confirm' }));

    expect(workspaceApi.deleteWorker).toHaveBeenCalledExactlyOnceWith(worker('u-2', 'Grace Hopper'));
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
  });

  /**
   * Verifies: Generate invitation copies the workspace's invitation URL and shows a check icon for 4 s.
   * Interacts with: WorkspaceService.generateInvitation, the real ConfigService.externalUrl,
   * ClipboardService.copyToClipboard, the 4 s timer.
   * Data: invitation code 'join-code-1'.
   */
  it('copies a new invitation link', async () => {
    const { workspaceApi, clipboard, user, fixture } = await renderEditor();
    const button = screen.getByRole('button', { name: 'Generate invitation' });
    expect(button.querySelector('svg')).toHaveAttribute('data-icon', 'user-gear');

    await user.click(button);

    expect(workspaceApi.generateInvitation).toHaveBeenCalledExactlyOnceWith('ws-1');
    expect(clipboard.copyToClipboard).toHaveBeenCalledExactlyOnceWith(
      `${window.location.protocol}//${window.location.host}/topo/ws-1/invite/join-code-1`,
    );
    expect(button.querySelector('svg')).toHaveAttribute('data-icon', 'clipboard-check');

    await vi.advanceTimersByTimeAsync(4000);
    fixture.detectChanges();
    expect(button.querySelector('svg')).toHaveAttribute('data-icon', 'user-gear');
  });

  /**
   * Verifies: a failed invitation or collaborator removal lets the error escape and shows the user
   * nothing (current behavior).
   * Interacts with: WorkspaceService.generateInvitation / deleteWorker (errors), captureUnhandledRxErrors.
   * Data: the request fails with a 403.
   */
  it.each([
    ['Generate invitation', 'generateInvitation'],
    ['Remove', 'deleteWorker'],
  ] as const)('shows nothing when %s fails (current behavior)', async (control, endpoint) => {
    const errors = captureUnhandledRxErrors();
    const failure = new Error('403');
    const { user, errorDiv, clipboard } = await renderEditor({ [endpoint]: () => throwError(() => failure) });

    if (control === 'Remove') {
      const row = screen.getByText('Grace Hopper').parentElement as HTMLElement;
      await user.click(within(row).getByRole('button', { name: 'Remove' }));
      await user.click(within(row).getByRole('button', { name: 'Confirm' }));
    } else {
      await user.click(screen.getByRole('button', { name: control }));
    }
    // rxjs reports the unhandled error from a (fake) setTimeout.
    await vi.advanceTimersByTimeAsync(0);

    // Current behavior.
    expect(errors).toEqual([failure]);
    expect(errorDiv().errors).toEqual([]);
    expect(clipboard.copyToClipboard).not.toHaveBeenCalled();
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
  });

  /**
   * Verifies: Clone, once confirmed, copies the workspace and opens the copy's settings.
   * Interacts with: the real ConfirmButtonComponent, WorkspaceService.clone, Router.navigate.
   * Data: clone returns ws-copy.
   */
  it('clones the workspace and opens the copy', async () => {
    const { workspaceApi, navigate, user } = await renderEditor();

    await user.click(screen.getByRole('button', { name: 'Clone' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(workspaceApi.clone).toHaveBeenCalledExactlyOnceWith('ws-1');
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['/topo', 'ws-copy', 'settings']);
  });

  /**
   * Verifies: Delete, once confirmed, deletes the workspace and goes home.
   * Interacts with: the real ConfirmButtonComponent, WorkspaceService.delete, Router.navigate.
   * Data: workspace ws-1.
   */
  it('deletes the workspace and goes home', async () => {
    const { workspaceApi, navigate, user } = await renderEditor();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(workspaceApi.delete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(workspaceApi.delete).toHaveBeenCalledExactlyOnceWith('ws-1');
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['/']);
  });

  /**
   * Verifies: a refused clone or delete goes to the error list and stays on the page.
   * Interacts with: WorkspaceService.clone / delete (errors), app-error-div (stub), Router.navigate.
   * Data: the request fails with WorkspaceLimitReached or ActionForbidden.
   */
  it.each([
    ['Clone', 'clone', 'WorkspaceLimitReached'],
    ['Delete', 'delete', 'ActionForbidden'],
  ] as const)('shows the error when %s is refused', async (control, endpoint, message) => {
    const failure = { error: { message } };
    const { navigate, user, errorDiv, fixture } = await renderEditor({ [endpoint]: () => throwError(() => failure) });

    await user.click(screen.getByRole('button', { name: control }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    fixture.detectChanges();

    expect(errorDiv().errors).toEqual([failure]);
    expect(navigate).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a collaborator without manage rights sees the same Delete, Remove and Generate invitation
   * controls as a manager; the editor reads no manage flag (current behavior).
   * Interacts with: the workspace's workers (canManage).
   * Data: a workspace whose only workers cannot manage it.
   */
  it('shows the manager controls whatever the collaborators can manage (current behavior)', async () => {
    await renderEditor({ workspace: workspace({ workers: [worker('u-2', 'Grace Hopper', false)] }) });

    // Current behavior.
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Generate invitation' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled();
  });
});
