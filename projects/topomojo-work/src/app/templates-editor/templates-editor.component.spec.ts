// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of, Subject, throwError } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertModule } from 'ngx-bootstrap/alert';
import { Template, Workspace, WorkspaceStats } from '../api/gen/models';
import { WorkspaceService } from '../api/workspace.service';
import { HubEvent, NotificationService } from '../notification.service';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { captureUnhandledRxErrors } from '../test-utils/unhandled-rx-errors';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { ConfirmButtonComponent } from '../utility/confirm-button/confirm-button.component';
import { ErrorDivComponent } from '../utility/error-div/error-div.component';
import { TemplatesEditorComponent } from './templates-editor.component';

@Component({ selector: 'app-template-editor', template: '', standalone: false })
class TemplateEditorStub {
  @Input() template!: Template;
  @Output() deleted = new EventEmitter<Template>();
}

@Component({ selector: 'app-template-selector', template: '', standalone: false })
class TemplateSelectorStub {
  @Input() workspaceId = '';
  @Output() added = new EventEmitter<Template>();
}

function template(id: string, name: string): Template {
  return {
    id, name, description: '', audience: '', networks: 'lan', iso: '', guestinfo: '', parentId: '', workspaceId: 'ws-1',
    replicas: 1, variant: 0, isHidden: false, isLinked: false,
  };
}

const ACTOR = { id: 'user-2', name: 'Other', color: 'info' };

describe('TemplatesEditorComponent', () => {
  beforeEach(() => {
    // The reminder alert dismisses itself after 10 s; fake timers keep that timeout from outliving the test.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderEditor(activeGamespaceCount = 0) {
    const workspace: Workspace = {
      id: 'ws-1', name: 'Lab', description: '', tags: '', author: '', audience: '', templateScope: '',
      templates: [template('tm-1', 'kali'), template('tm-2', 'win10')],
      stats: { id: 'ws-1', activeGamespaceCount, launchCount: 3, lastActivity: '' },
    };
    const hub = { templateEvents: new Subject<HubEvent>() } satisfies Pick<NotificationService, 'templateEvents'>;
    const workspaceApi = {
      deleteWorkspaceGames: vi.fn((_id: string) => of<WorkspaceStats>({ id: 'ws-1', activeGamespaceCount: 0, launchCount: 3, lastActivity: '' })),
    } satisfies ApiStub<WorkspaceService>;
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const result = await renderComponent(TemplatesEditorComponent, {
      declarations: [TemplateEditorStub, TemplateSelectorStub, ConfirmButtonComponent, ErrorDivComponent, CamelspacePipe],
      imports: [FontAwesomeModule, AlertModule],
      componentInputs: { workspace },
      providers: [
        { provide: NotificationService, useValue: hub },
        { provide: WorkspaceService, useValue: workspaceApi },
      ],
    });
    return { ...result, workspace, hub, workspaceApi, user };
  }

  function editors(fixture: ComponentFixture<TemplatesEditorComponent>): string[] {
    return fixture.debugElement.queryAll(By.directive(TemplateEditorStub)).map((d) => (d.componentInstance as TemplateEditorStub).template.name);
  }

  /**
   * Verifies: the component mounts with the workspace it edits.
   * Interacts with: getDefaultProviders, NotificationService stub.
   * Data: a workspace with two templates.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderEditor();

    expect(fixture.componentInstance).toBeInstanceOf(TemplatesEditorComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: one template editor per workspace template, the template selector for this workspace, the idle-VM reminder and the admin template manager link.
   * Interacts with: TemplateEditorStub and TemplateSelectorStub inputs, AlertModule, RouterLink.
   * Data: workspace ws-1 with templates kali and win10, no running gamespaces.
   */
  it('lists the workspace templates with the selector and links', async () => {
    const { fixture } = await renderEditor();

    expect(editors(fixture)).toEqual(['kali', 'win10']);
    expect(fixture.debugElement.query(By.directive(TemplateSelectorStub)).componentInstance.workspaceId).toBe('ws-1');
    expect(screen.getByRole('alert')).toHaveTextContent('Please delete template vm\'s when they are not in use.');
    expect(screen.getByRole('link', { name: 'Template Manager (admin)' })).toHaveAttribute('href', '/admin/templates?term=ws-1');
    expect(screen.queryByText(/There are gamespaces running/)).not.toBeInTheDocument();
  });

  /**
   * Verifies: the idle-VM reminder dismisses itself after 10 seconds.
   * Interacts with: AlertModule (dismissOnTimeout).
   * Data: the default workspace; 10 s pass.
   */
  it('dismisses the idle-VM reminder after 10 seconds', async () => {
    const { fixture } = await renderEditor();

    await vi.advanceTimersByTimeAsync(10000);
    fixture.detectChanges();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  /**
   * Verifies: running gamespaces show a warning with a delete button counting them (singular and plural).
   * Interacts with: the stats.activeGamespaceCount of the workspace.
   * Data: one, then (another render) three active gamespaces.
   */
  it.each([
    [1, 'Delete 1 Gamespace'],
    [3, 'Delete 3 Gamespaces'],
  ])('warns about %i running gamespaces', async (count, label) => {
    await renderEditor(count);

    expect(screen.getByText(/There are gamespaces running from this workspace/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
  });

  /**
   * Verifies: confirming the delete removes the workspace's gamespaces and clears the warning.
   * Interacts with: WorkspaceService.deleteWorkspaceGames, real ConfirmButtonComponent.
   * Data: two active gamespaces.
   */
  it('deletes the running gamespaces', async () => {
    const { workspaceApi, user } = await renderEditor(2);

    await user.click(screen.getByRole('button', { name: 'Delete 2 Gamespaces' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(workspaceApi.deleteWorkspaceGames).toHaveBeenCalledWith('ws-1');
    expect(screen.queryByText(/There are gamespaces running/)).not.toBeInTheDocument();
  });

  /**
   * Verifies: a failed gamespace delete shows its error and leaves the running-gamespaces warning up.
   * Interacts with: WorkspaceService.deleteWorkspaceGames (errors), the real ErrorDivComponent, captureUnhandledRxErrors.
   * Data: two active gamespaces; the delete fails with a 500.
   */
  it('shows a failed gamespace delete', async () => {
    const { fixture, workspaceApi, user } = await renderEditor(2);
    const errors = captureUnhandledRxErrors();
    workspaceApi.deleteWorkspaceGames.mockReturnValue(throwError(() => new Error('The delete failed.')));
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Delete 2 Gamespaces' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(errors).toEqual([]);
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(2);
    expect(within(alerts[1]).getByText('The delete failed.')).toBeInTheDocument();
    expect(screen.getByText(/There are gamespaces running/)).toBeInTheDocument();
  });

  /**
   * Verifies: hub template events add a new template, replace an updated one, and remove a deleted one.
   * Interacts with: NotificationService.templateEvents.
   * Data: TEMPLATE.ADDED ubuntu, TEMPLATE.UPDATED kali renamed kali-2026, TEMPLATE.REMOVED win10.
   */
  it('follows template events from the hub', async () => {
    const { fixture, hub } = await renderEditor();

    hub.templateEvents.next({ action: 'TEMPLATE.ADDED', actor: ACTOR, model: template('tm-3', 'ubuntu') });
    fixture.detectChanges();
    expect(editors(fixture)).toEqual(['kali', 'win10', 'ubuntu']);

    hub.templateEvents.next({ action: 'TEMPLATE.UPDATED', actor: ACTOR, model: template('tm-1', 'kali-2026') });
    fixture.detectChanges();
    expect(editors(fixture)).toEqual(['kali-2026', 'win10', 'ubuntu']);

    hub.templateEvents.next({ action: 'TEMPLATE.REMOVED', actor: ACTOR, model: template('tm-2', 'win10') });
    fixture.detectChanges();
    expect(editors(fixture)).toEqual(['kali-2026', 'ubuntu']);
  });

  /**
   * Verifies: an ADDED event for a template already listed, and UPDATED or REMOVED events for one not listed, change nothing.
   * Interacts with: NotificationService.templateEvents.
   * Data: TEMPLATE.ADDED kali (tm-1, present), TEMPLATE.UPDATED and TEMPLATE.REMOVED for tm-9 (absent).
   */
  it('ignores template events that do not match the list', async () => {
    const { fixture, hub } = await renderEditor();

    hub.templateEvents.next({ action: 'TEMPLATE.ADDED', actor: ACTOR, model: template('tm-1', 'kali copy') });
    hub.templateEvents.next({ action: 'TEMPLATE.UPDATED', actor: ACTOR, model: template('tm-9', 'ghost') });
    hub.templateEvents.next({ action: 'TEMPLATE.REMOVED', actor: ACTOR, model: template('tm-9', 'ghost') });
    fixture.detectChanges();

    expect(editors(fixture)).toEqual(['kali', 'win10']);
  });

  /**
   * Verifies: a template added from the selector or deleted from its editor shows only once the hub reports it.
   * Interacts with: TemplateSelectorStub added and TemplateEditorStub deleted outputs.
   * Data: the selector emits ubuntu; the kali editor emits deleted.
   */
  it('waits for the hub to change the list after an add or delete', async () => {
    const { fixture } = await renderEditor();

    fixture.debugElement.query(By.directive(TemplateSelectorStub)).componentInstance.added.emit(template('tm-3', 'ubuntu'));
    fixture.debugElement.query(By.directive(TemplateEditorStub)).componentInstance.deleted.emit(template('tm-1', 'kali'));
    fixture.detectChanges();

    expect(editors(fixture)).toEqual(['kali', 'win10']);
  });

  /**
   * Verifies: after the editor closes, hub template events no longer change the workspace's template list.
   * Interacts with: NotificationService.templateEvents, the component's destroy.
   * Data: the fixture destroyed, then TEMPLATE.REMOVED kali.
   */
  it('stops following the hub when it closes', async () => {
    const { fixture, hub, workspace } = await renderEditor();

    fixture.destroy();
    hub.templateEvents.next({ action: 'TEMPLATE.REMOVED', actor: ACTOR, model: template('tm-1', 'kali') });

    expect(workspace.templates?.map((t) => t.name)).toEqual(['kali', 'win10']);
  });
});
