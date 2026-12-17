// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { Component, Input } from '@angular/core';
import { ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, of, Subject, throwError } from 'rxjs';
import { delay } from 'rxjs/operators';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertModule } from 'ngx-bootstrap/alert';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { Template, TemplateSummary, Vm } from '../api/gen/models';
import { TemplateService } from '../api/template.service';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { captureUnhandledRxErrors, flush } from '../test-utils/unhandled-rx-errors';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { ConfirmButtonComponent } from '../utility/confirm-button/confirm-button.component';
import { ErrorDivComponent } from '../utility/error-div/error-div.component';
import { VmControllerComponent } from '../utility/vm-controller/vm-controller.component';
import { TemplateEditorComponent } from './template-editor.component';

@Component({
  selector: 'app-vm-controller',
  template: '',
  standalone: false,
  providers: [{ provide: VmControllerComponent, useExisting: VmControllerStub }],
})
class VmControllerStub {
  @Input() template: Template | TemplateSummary = { id: '', name: '', workspaceId: '' };
  @Input() vm: Vm = {};
  @Input() hideDelete = false;
  @Input() fullbleed = true;
  task$ = new Subject<string>();
}

@Component({ selector: 'app-template-editor-form', template: '', standalone: false })
class TemplateEditorFormStub {
  @Input() template!: Template;
}

function template(overrides: Partial<Template> = {}): Template {
  return {
    id: 'tm-1', name: 'Kali-Box', description: 'Attack box\nuser: kali', audience: '', networks: 'lan wan',
    iso: 'ws-1/tools/kit.iso', guestinfo: 'var1=test', parentId: 'parent-1', parentName: 'kali-2025', workspaceId: 'ws-1',
    replicas: 1, variant: 0, isHidden: false, isLinked: true,
    ...overrides,
  };
}

/** An API response that arrives after the current turn, as HTTP does. */
function later<T>(value: T): Observable<T> {
  return of(value).pipe(delay(0));
}

describe('TemplateEditorComponent', () => {
  async function renderEditor(options: { template?: Template; siblings?: TemplateSummary[] } = {}) {
    const templateApi = {
      listSiblings: vi.fn((_id: string, _pub: boolean) => later(options.siblings ?? [])),
      unlink: vi.fn(() => later(template({ isLinked: false, parentId: '', parentName: 'kali-2025' }))),
      relink: vi.fn(() => later(template({ id: 'tm-1', parentId: 'parent-2', parentName: 'kali-2026' }))),
      delete: vi.fn((_id: string) => later(null)),
    } satisfies ApiStub<TemplateService>;
    const deleted = vi.fn();
    const user = userEvent.setup();
    const result = await renderComponent(TemplateEditorComponent, {
      declarations: [VmControllerStub, TemplateEditorFormStub, ConfirmButtonComponent, ErrorDivComponent, CamelspacePipe],
      imports: [FontAwesomeModule, ButtonsModule, TooltipModule, AlertModule],
      componentInputs: { template: options.template ?? template() },
      providers: [{ provide: TemplateService, useValue: templateApi }],
      on: { deleted },
    });
    await result.fixture.whenStable();
    result.fixture.detectChanges();
    return { ...result, templateApi, deleted, user };
  }

  function toolbar(fixture: ComponentFixture<TemplateEditorComponent>): VmControllerStub {
    return fixture.debugElement.query(By.directive(VmControllerStub)).componentInstance;
  }

  async function settle(fixture: ComponentFixture<TemplateEditorComponent>) {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /**
   * Verifies: the component mounts with the template it edits.
   * Interacts with: getDefaultProviders, TemplateService stub (listSiblings).
   * Data: a linked template.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderEditor();

    expect(fixture.componentInstance).toBeInstanceOf(TemplateEditorComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the template name shows in lower case with its parent, and the VM controller gets the template.
   * Interacts with: VmControllerStub template input.
   * Data: template "Kali-Box" linked to "kali-2025".
   */
  it('shows the template and its VM controls', async () => {
    const { fixture } = await renderEditor();

    expect(screen.getByText('kali-box')).toBeInTheDocument();
    expect(screen.getByText('kali-2025')).toBeInTheDocument();
    expect(toolbar(fixture).template).toEqual(template());
    expect(screen.queryByText('Cannot edit while template is deployed.')).not.toBeInTheDocument();
  });

  /**
   * Verifies: the editor asks for the template's published siblings and offers each other one as a new parent.
   * Interacts with: TemplateService.listSiblings.
   * Data: siblings tm-1 (itself) and tm-2 "kali-2026" of a linked template.
   */
  it('offers sibling templates as a new parent', async () => {
    const siblings = [
      { id: 'tm-1', name: 'kali-box', workspaceId: 'ws-1' },
      { id: 'tm-2', name: 'kali-2026', workspaceId: 'ws-9' },
    ];
    const { templateApi } = await renderEditor({ siblings });

    expect(templateApi.listSiblings).toHaveBeenCalledWith('tm-1', true);
    expect(screen.getByText('Change parent to kali-2026?')).toBeInTheDocument();
    expect(screen.queryByText('Change parent to kali-box?')).not.toBeInTheDocument();
  });

  /**
   * Verifies: for an unlinked template the sibling offer reads as a manual match.
   * Interacts with: TemplateService.listSiblings.
   * Data: an unlinked template with sibling "kali-2026".
   */
  it('words the sibling offer for an unlinked template', async () => {
    await renderEditor({ template: template({ isLinked: false }), siblings: [{ id: 'tm-2', name: 'kali-2026', workspaceId: 'ws-9' }] });

    expect(screen.getByText('Manually updated to match kali-2026?')).toBeInTheDocument();
  });

  /**
   * Verifies: Resolve (after Confirm) relinks the template to the sibling and reloads the siblings for the result.
   * Interacts with: TemplateService (relink, listSiblings), real ConfirmButtonComponent.
   * Data: sibling tm-2; relink returns the template with parent "kali-2026".
   */
  it('relinks the template to a sibling', async () => {
    const { fixture, templateApi, user } = await renderEditor({ siblings: [{ id: 'tm-2', name: 'kali-2026', workspaceId: 'ws-9' }] });
    const offer = screen.getByText('Change parent to kali-2026?').parentElement as HTMLElement;

    await user.click(within(offer).getByRole('button', { name: 'Resolve' }));
    await user.click(within(offer).getByRole('button', { name: 'Confirm' }));
    await settle(fixture);

    expect(templateApi.relink).toHaveBeenCalledWith({ templateId: 'tm-1', parentId: 'tm-2', workspaceId: 'ws-1' });
    expect(templateApi.listSiblings).toHaveBeenCalledTimes(2);
    expect(screen.getByText('kali-2026')).toBeInTheDocument();
  });

  /**
   * Verifies: the edit toggle shows the template form, the Unlink control for a linked template, and Delete.
   * Interacts with: ButtonsModule btnCheckbox, TemplateEditorFormStub template input.
   * Data: a linked template whose VM is not deployed.
   */
  it('opens the template form when editing an undeployed template', async () => {
    const { fixture, user } = await renderEditor();
    expect(fixture.debugElement.query(By.directive(TemplateEditorFormStub))).toBeNull();

    await user.click(screen.getByRole('button', { name: 'toggle edit' }));

    expect(fixture.debugElement.query(By.directive(TemplateEditorFormStub)).componentInstance.template).toEqual(template());
    expect(screen.queryByText('Cannot edit while template is deployed.')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unlink' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Template' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'toggle edit' }));
    expect(fixture.debugElement.query(By.directive(TemplateEditorFormStub))).toBeNull();
  });

  /**
   * Verifies: an unlinked template's form has no Unlink control.
   * Interacts with: ButtonsModule btnCheckbox.
   * Data: an unlinked template, editing.
   */
  it('offers no Unlink for an unlinked template', async () => {
    const { user } = await renderEditor({ template: template({ isLinked: false }) });

    await user.click(screen.getByRole('button', { name: 'toggle edit' }));

    expect(screen.queryByRole('button', { name: 'Unlink' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Template' })).toBeInTheDocument();
  });

  /**
   * Verifies: while the template's VM is deployed, editing shows its settings read-only and offers no form, Unlink or Delete.
   * Interacts with: VmControllerStub vm (the deployed VM the controller holds).
   * Data: the controller holds VM vm-1; editing toggled on.
   */
  it('shows the settings read-only while the template is deployed', async () => {
    const { fixture, user } = await renderEditor();
    toolbar(fixture).vm = { id: 'vm-1', name: 'kali-box#ws-1' };

    await user.click(screen.getByRole('button', { name: 'toggle edit' }));

    expect(screen.getByText('Cannot edit while template is deployed.')).toBeInTheDocument();
    const rows = within(screen.getByRole('table')).getAllByRole('row').map((r) => r.textContent?.trim());
    expect(rows).toEqual([
      'DescriptionAttack box\nuser: kali',
      'Networkslan wan',
      'Isokit.iso',
      'Guest Settingsvar1=test',
      'Replicas1',
      'AccessVisible',
      'LinkLinked to kali-2025',
    ]);
    expect(fixture.debugElement.query(By.directive(TemplateEditorFormStub))).toBeNull();
    expect(screen.queryByRole('button', { name: 'Unlink' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Template' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: Unlink (after Confirm) unlinks the template, shows the result and tells the VM controller to refresh.
   * Interacts with: TemplateService.unlink, VmControllerStub task$, real ConfirmButtonComponent.
   * Data: a linked template, editing; unlink returns it unlinked.
   */
  it('unlinks the template', async () => {
    const { fixture, templateApi, user } = await renderEditor();
    const tasks: string[] = [];
    toolbar(fixture).task$.subscribe((t) => tasks.push(t));
    await user.click(screen.getByRole('button', { name: 'toggle edit' }));

    await user.click(screen.getByRole('button', { name: 'Unlink' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await settle(fixture);

    expect(templateApi.unlink).toHaveBeenCalledWith({ templateId: 'tm-1', workspaceId: 'ws-1' });
    expect(tasks).toEqual(['']);
    expect(screen.queryByRole('button', { name: 'Unlink' })).not.toBeInTheDocument();
    expect(toolbar(fixture).template).toEqual(expect.objectContaining({ isLinked: false }));
  });

  /**
   * Verifies: Delete Template (after Confirm) deletes the template and emits it as deleted.
   * Interacts with: TemplateService.delete, the deleted output, real ConfirmButtonComponent.
   * Data: template tm-1, editing.
   */
  it('deletes the template and reports it', async () => {
    const { fixture, templateApi, deleted, user } = await renderEditor();
    await user.click(screen.getByRole('button', { name: 'toggle edit' }));

    await user.click(screen.getByRole('button', { name: 'Delete Template' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await settle(fixture);

    expect(templateApi.delete).toHaveBeenCalledWith('tm-1');
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(deleted).toHaveBeenCalledWith(template());
  });

  /**
   * Verifies: a failed unlink, relink or delete shows its error, changes nothing else on screen and emits nothing.
   * Interacts with: TemplateService (unlink, relink, delete fail in turn), the real ErrorDivComponent, captureUnhandledRxErrors, real ConfirmButtonComponent.
   * Data: per row, the action's request fails with a 409; the template is linked, editing, with sibling kali-2026.
   */
  it.each([
    { action: 'unlink', button: 'Unlink' },
    { action: 'relink', button: 'Resolve' },
    { action: 'delete', button: 'Delete Template' },
  ] as const)('shows a failed $action', async ({ action, button }) => {
    const { fixture, templateApi, deleted, user } = await renderEditor({ siblings: [{ id: 'tm-2', name: 'kali-2026', workspaceId: 'ws-9' }] });
    const errors = captureUnhandledRxErrors();
    templateApi[action].mockReturnValue(throwError(() => new Error(`The ${action} failed.`)));
    await user.click(screen.getByRole('button', { name: 'toggle edit' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: button }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await flush();
    fixture.detectChanges();

    expect(errors).toEqual([]);
    expect(screen.getByRole('alert')).toHaveTextContent(`The ${action} failed.`);
    expect(deleted).not.toHaveBeenCalled();
    expect(screen.getByText('kali-2025')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unlink' })).toBeInTheDocument();
  });
});
