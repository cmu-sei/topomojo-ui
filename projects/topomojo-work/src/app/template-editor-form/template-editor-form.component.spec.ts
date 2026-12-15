// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, of, throwError } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { AlertModule } from 'ngx-bootstrap/alert';
import { ChangedTemplate, IsoFile, Template } from '../api/gen/models';
import { TemplateService } from '../api/template.service';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { ErrorDivComponent } from '../utility/error-div/error-div.component';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { TemplateEditorFormComponent } from './template-editor-form.component';

@Component({ selector: 'app-iso-selector', template: '', standalone: false })
class IsoSelectorStub {
  @Input() guid = '';
  @Input() collapsed = false;
  @Input() canDelete = false;
  @Input() showWorkspaceContext = false;
  @Output() added = new EventEmitter<IsoFile>();
  @Output() deleted = new EventEmitter<IsoFile>();
}

function template(overrides: Partial<Template> = {}): Template {
  return {
    id: 'tm-1', name: 'kali-box', description: 'Attack box', audience: '', networks: 'lan',
    iso: 'ws-1/tools/kit.iso', guestinfo: 'var1=test', parentId: 'parent-1', parentName: 'kali-2025', workspaceId: 'ws-1',
    replicas: 1, variant: 0, isHidden: false, isLinked: true,
    ...overrides,
  };
}

/** The form value the component sends: every named control, in template order. */
function saved(overrides: Partial<ChangedTemplate> = {}): ChangedTemplate {
  return {
    id: 'tm-1', iso: 'ws-1/tools/kit.iso', name: 'kali-box', description: 'Attack box', networks: 'lan',
    guestinfo: 'var1=test', replicas: 1, variant: 0, isHidden: false,
    ...overrides,
  };
}

describe('TemplateEditorFormComponent', () => {
  async function renderForm(options: { template?: Template; update?: (t: ChangedTemplate) => Observable<unknown> } = {}) {
    const templateApi = {
      update: vi.fn(options.update ?? ((_t: ChangedTemplate) => of(null))),
    } satisfies ApiStub<TemplateService>;
    const user = userEvent.setup();
    const result = await renderComponent(TemplateEditorFormComponent, {
      declarations: [IsoSelectorStub, ErrorDivComponent, CamelspacePipe],
      imports: [FontAwesomeModule, ButtonsModule, AlertModule],
      componentInputs: { template: options.template ?? template() },
      providers: [{ provide: TemplateService, useValue: templateApi }],
    });
    // ngModel writes its first values in a microtask.
    await result.fixture.whenStable();
    result.fixture.detectChanges();
    return { ...result, templateApi, user };
  }

  function isoSelector(fixture: ComponentFixture<TemplateEditorFormComponent>): IsoSelectorStub {
    return fixture.debugElement.query(By.directive(IsoSelectorStub)).componentInstance;
  }

  /** Replaces a field's text and leaves it (the form updates on blur). */
  async function edit(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) {
    await user.clear(field);
    await user.type(field, text);
    await user.tab();
  }

  /**
   * Verifies: the component mounts with the template it edits.
   * Interacts with: getDefaultProviders, TemplateService stub.
   * Data: a linked template.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderForm();

    expect(fixture.componentInstance).toBeInstanceOf(TemplateEditorFormComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the fields show the template's values, the ISO by file name, its parent, and the ISO selector gets the workspace.
   * Interacts with: FormsModule ngModel, IsoSelectorStub guid input.
   * Data: template kali-box in workspace ws-1 with an ISO at ws-1/tools/kit.iso.
   */
  it('shows the template settings', async () => {
    const { fixture, templateApi } = await renderForm();

    expect(screen.getByLabelText('Name')).toHaveValue('kali-box');
    expect(screen.getByLabelText('Description')).toHaveValue('Attack box');
    expect(screen.getByLabelText('Networks')).toHaveValue('lan');
    expect(screen.getByLabelText('Guest Settings')).toHaveValue('var1=test');
    expect(screen.getByLabelText('Replicas')).toHaveValue(1);
    expect(screen.getByLabelText('Variant')).toHaveValue(0);
    expect(fixture.nativeElement.querySelector('#iso-input')).toHaveTextContent(/^kit\.iso$/);
    expect(screen.getByText('kali-2025')).toBeInTheDocument();
    expect(isoSelector(fixture).guid).toBe('ws-1');
    expect(templateApi.update).not.toHaveBeenCalled();
  });

  /**
   * Verifies: leaving an edited field saves the whole template form.
   * Interacts with: TemplateService.update (NgForm valueChanges, updateOn blur).
   * Data: networks changed to "lan dmz", then replicas to 3.
   */
  it('saves the template when an edited field loses focus', async () => {
    const { templateApi, user } = await renderForm();

    await edit(user, screen.getByLabelText('Networks'), 'lan dmz');
    expect(templateApi.update).toHaveBeenCalledTimes(1);
    expect(templateApi.update).toHaveBeenLastCalledWith(saved({ networks: 'lan dmz' }));

    await edit(user, screen.getByLabelText('Replicas'), '3');
    expect(templateApi.update).toHaveBeenLastCalledWith(saved({ networks: 'lan dmz', replicas: 3 }));
  });

  /**
   * Verifies: spaces typed in the name become dashes in the field.
   * Interacts with: the name field's input handler, TemplateService.update.
   * Data: the name replaced with "web server".
   */
  it('replaces spaces in the name with dashes', async () => {
    const { templateApi, user } = await renderForm();

    await edit(user, screen.getByLabelText('Name'), 'web server');

    expect(screen.getByLabelText('Name')).toHaveValue('web-server');
    expect(templateApi.update).toHaveBeenLastCalledWith(saved({ name: 'web-server' }));
  });

  /**
   * Verifies: an empty name shows the name message and is not saved.
   * Interacts with: the required validator, TemplateService.update.
   * Data: the name cleared, then the field left.
   */
  it('requires a name before saving', async () => {
    const { templateApi, user } = await renderForm();
    expect(screen.getByText('Please enter a name for this template.')).not.toBeVisible();

    await user.clear(screen.getByLabelText('Name'));
    await user.tab();

    expect(screen.getByText('Please enter a name for this template.')).toBeVisible();
    expect(templateApi.update).not.toHaveBeenCalled();
  });

  /**
   * Verifies: picking an ISO shows its file name and saves it; Remove clears and saves an empty ISO.
   * Interacts with: IsoSelectorStub added output, TemplateService.update.
   * Data: the selector emits ws-1/other.iso; then Remove is clicked.
   */
  it('sets and clears the template ISO', async () => {
    const { fixture, templateApi, user } = await renderForm();

    isoSelector(fixture).added.emit({ path: 'ws-1/other.iso', display: 'other.iso' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#iso-input')).toHaveTextContent(/^other\.iso$/);
    expect(templateApi.update).toHaveBeenLastCalledWith(saved({ iso: 'ws-1/other.iso' }));

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(fixture.nativeElement.querySelector('#iso-input')).toHaveTextContent(/^$/);
    expect(templateApi.update).toHaveBeenLastCalledWith(saved({ iso: '' }));
  });

  /**
   * Verifies: the console toggle hides the console from players at once (it saves on change, not blur).
   * Interacts with: ButtonsModule btnCheckbox (inverted true/false values), TemplateService.update.
   * Data: a visible template; the toggle clicked.
   */
  it('hides the console from players with the toggle', async () => {
    const { fixture, templateApi, user } = await renderForm();
    const toggle = screen.getByLabelText('toggle console visibility');
    expect(toggle.querySelector('[data-icon="toggle-on"]')).toBeInTheDocument();

    await user.click(toggle);

    expect(templateApi.update).toHaveBeenLastCalledWith(saved({ isHidden: true }));
    fixture.detectChanges();
    expect(toggle.querySelector('[data-icon="toggle-off"]')).toBeInTheDocument();
  });

  /**
   * Verifies: a failed save shows its error, and the next edit still saves with every change so far.
   * Interacts with: TemplateService.update (fails once), the real app-error-div.
   * Data: networks edited (update fails with a 500), then description edited.
   */
  it('shows a failed save and saves the next edit', async () => {
    const failure = new HttpErrorResponse({ status: 500, error: { message: 'Template update failed' } });
    const update = vi.fn<(t: ChangedTemplate) => Observable<unknown>>()
      .mockReturnValueOnce(throwError(() => failure))
      .mockReturnValue(of(null));
    const { templateApi, user, fixture } = await renderForm({ update });

    await edit(user, screen.getByLabelText('Networks'), 'dmz');
    fixture.detectChanges();
    expect(screen.getByRole('alert')).toHaveTextContent('Template update failed');

    await edit(user, screen.getByLabelText('Description'), 'Changed');

    expect(templateApi.update).toHaveBeenCalledTimes(2);
    expect(templateApi.update).toHaveBeenLastCalledWith(saved({ networks: 'dmz', description: 'Changed' }));
  });
});
