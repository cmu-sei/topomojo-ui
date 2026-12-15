// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UntypedFormGroup } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of, throwError } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertModule } from 'ngx-bootstrap/alert';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { ChallengeSpec, Workspace } from '../api/gen/models';
import { WorkspaceService } from '../api/workspace.service';
import { ConfigService } from '../config.service';
import { ApiStub } from '../test-utils/api-stub';
import { FakeMonacoEditorComponent } from '../test-utils/fake-monaco-editor';
import { renderComponent } from '../test-utils/render-component';
import { captureUnhandledRxErrors } from '../test-utils/unhandled-rx-errors';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { ConfirmButtonComponent } from '../utility/confirm-button/confirm-button.component';
import { ErrorDivComponent } from '../utility/error-div/error-div.component';
import { ChallengeEditorComponent } from './challenge-editor.component';

@Component({ selector: 'app-variant-form', template: '', standalone: false })
class VariantFormStub {
  @Input() form!: UntypedFormGroup;
  @Input() index = 0;
  @Input() detail = false;
  @Input() guid = '';
}

function workspace(id: string): Workspace {
  return {
    id, name: 'Lab', description: '', tags: '', author: '', audience: '', templateScope: '',
    stats: { id, activeGamespaceCount: 0, launchCount: 0, lastActivity: '' },
  };
}

const WS = workspace('ws-1111');

function challenge(): ChallengeSpec {
  return {
    text: 'Find the flag.',
    transforms: [{ key: 'flag', value: 'hex:8' }],
    variants: [
      { text: 'First', iso: { file: '', targets: '' }, sections: [{ name: 'One', questions: [{ text: 'Flag?', answer: '##flag##' }] }] },
      { text: 'Second', iso: { file: '', targets: '' }, sections: [{ name: 'Two', questions: [{ text: 'Again?', answer: 'yes' }] }] },
    ],
  };
}

describe('ChallengeEditorComponent', () => {
  beforeEach(() => {
    // ngOnChanges defers the id by setTimeout(0) and the load is debounced 200 ms.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderEditor(options: { spec?: ChallengeSpec; config?: Pick<ConfigService, 'embeddedMonacoOptions' | 'local' | 'updateLocal'> } = {}) {
    const workspaceApi = {
      getWorkspaceChallenge: vi.fn((_id: string) => of(options.spec ?? challenge())),
      putWorkspaceChallenge: vi.fn((_id: string, _model: ChallengeSpec) => of(null)),
    } satisfies ApiStub<WorkspaceService>;
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const result = await renderComponent(ChallengeEditorComponent, {
      declarations: [FakeMonacoEditorComponent, VariantFormStub, ConfirmButtonComponent, ErrorDivComponent, CamelspacePipe],
      imports: [FontAwesomeModule, ButtonsModule, TooltipModule, AlertModule],
      componentInputs: { summary: WS },
      providers: [
        { provide: WorkspaceService, useValue: workspaceApi },
        ...(options.config ? [{ provide: ConfigService, useValue: options.config }] : []),
      ],
    });
    return { ...result, workspaceApi, user };
  }

  /** Runs the deferred id, the 200 ms debounce and the load, then renders the form. */
  async function load(fixture: ComponentFixture<ChallengeEditorComponent>): Promise<void> {
    await vi.advanceTimersByTimeAsync(200);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
  }

  function variants(fixture: ComponentFixture<ChallengeEditorComponent>): VariantFormStub[] {
    return fixture.debugElement.queryAll(By.directive(VariantFormStub)).map((d) => d.componentInstance);
  }

  function textEditor(fixture: ComponentFixture<ChallengeEditorComponent>): FakeMonacoEditorComponent {
    return fixture.debugElement.query(By.directive(FakeMonacoEditorComponent)).componentInstance;
  }

  function variantBlock(n: number): HTMLElement {
    return screen.getByText(`Variant ${n}`).closest('.form-group') as HTMLElement;
  }

  async function confirm(user: ReturnType<typeof userEvent.setup>, scope: HTMLElement, name: string) {
    await user.click(within(scope).getByRole('button', { name }));
    await user.click(within(scope).getByRole('button', { name: 'Confirm' }));
  }

  /**
   * Verifies: the component mounts with the stubs it needs.
   * Interacts with: getDefaultProviders, WorkspaceService stub, real ConfigService and ChallengeFormService.
   * Data: one workspace summary.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderEditor();

    expect(fixture.componentInstance).toBeInstanceOf(ChallengeEditorComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the workspace challenge is loaded once and shown: transform fields, the markdown in the editor, one variant form per variant.
   * Interacts with: WorkspaceService.getWorkspaceChallenge, real ChallengeFormService, FakeMonacoEditorComponent (formControlName), VariantFormStub inputs.
   * Data: a challenge with one transform and two variants.
   */
  it('loads the challenge into the form', async () => {
    const { fixture, workspaceApi } = await renderEditor();
    expect(screen.queryByLabelText('transform key')).not.toBeInTheDocument();

    await load(fixture);

    expect(workspaceApi.getWorkspaceChallenge).toHaveBeenCalledTimes(1);
    expect(workspaceApi.getWorkspaceChallenge).toHaveBeenCalledWith(WS.id);
    expect(screen.getByLabelText('transform key')).toHaveValue('flag');
    expect(screen.getByLabelText('transform value')).toHaveValue('hex:8');
    expect(textEditor(fixture).value).toBe('Find the flag.');
    expect(textEditor(fixture).editor?.getValue()).toBe('Find the flag.');
    expect(textEditor(fixture).options).toEqual(expect.objectContaining({ language: 'markdown', wordWrap: 'on' }));
    const [first, second] = variants(fixture);
    expect(variants(fixture)).toHaveLength(2);
    expect(first.form.value.text).toBe('First');
    expect([first.index, second.index]).toEqual([0, 1]);
    expect([first.guid, second.guid]).toEqual([WS.id, WS.id]);
    expect(variants(fixture).map((v) => v.detail === true)).toEqual([false, false]);
    expect(screen.getByText('Variant 2')).toBeInTheDocument();
  });

  /**
   * Verifies: switching to another workspace loads its challenge, and setting the same workspace again does not reload.
   * Interacts with: WorkspaceService.getWorkspaceChallenge (debounce, distinctUntilChanged).
   * Data: workspace ws-1111, then ws-2222, then ws-2222 again.
   */
  it('reloads the challenge only when the workspace changes', async () => {
    const { fixture, workspaceApi } = await renderEditor();
    await load(fixture);

    fixture.componentRef.setInput('summary', workspace('ws-2222'));
    fixture.detectChanges();
    await load(fixture);
    fixture.componentRef.setInput('summary', workspace('ws-2222'));
    fixture.detectChanges();
    await load(fixture);

    expect(workspaceApi.getWorkspaceChallenge.mock.calls).toEqual([[WS.id], ['ws-2222']]);
  });

  /**
   * Verifies: both Save buttons send the edited form (transforms, markdown from the editor, variants) for this workspace.
   * Interacts with: WorkspaceService.putWorkspaceChallenge, FakeMonacoEditor.type (value accessor).
   * Data: the transform value changed to "int:1-9", "Intro. " typed into the markdown editor.
   */
  it('saves the edited challenge', async () => {
    const { fixture, workspaceApi, user } = await renderEditor();
    await load(fixture);
    const value = screen.getByLabelText('transform value');
    await user.clear(value);
    await user.type(value, 'int:1-9');
    textEditor(fixture).editor!.type('Intro. ');

    await user.click(screen.getByRole('button', { name: 'Save your challenge configuration.' }));

    expect(workspaceApi.putWorkspaceChallenge).toHaveBeenCalledTimes(1);
    const [id, model] = workspaceApi.putWorkspaceChallenge.mock.calls[0];
    expect(id).toBe(WS.id);
    expect(model.text).toBe('Intro. Find the flag.');
    expect(model.transforms).toEqual([{ key: 'flag', value: 'int:1-9' }]);
    expect(model.variants?.map((v) => v.text)).toEqual(['First', 'Second']);

    const bottom = screen.getAllByRole('button', { name: 'Save' }).at(-1)!;
    await user.click(bottom);
    expect(workspaceApi.putWorkspaceChallenge).toHaveBeenCalledTimes(2);
    expect(workspaceApi.putWorkspaceChallenge.mock.calls[1]).toEqual([WS.id, model]);
  });

  /**
   * Verifies: a failed save shows its error, and no error shows before it.
   * Interacts with: WorkspaceService.putWorkspaceChallenge (errors), the real ErrorDivComponent, captureUnhandledRxErrors.
   * Data: putWorkspaceChallenge fails with a 500.
   */
  it('shows a failed save', async () => {
    const { fixture, workspaceApi, user } = await renderEditor();
    await load(fixture);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const errors = captureUnhandledRxErrors();
    workspaceApi.putWorkspaceChallenge.mockReturnValue(throwError(() => new Error('Save failed')));

    await user.click(screen.getByRole('button', { name: 'Save your challenge configuration.' }));
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(errors).toEqual([]);
    expect(screen.getByRole('alert')).toHaveTextContent('Save failed');
  });

  /**
   * Verifies: Add Transform adds a blank key/value row and Remove (after Confirm) deletes a row from the saved model.
   * Interacts with: real ChallengeFormService.mapTransform, real ConfirmButtonComponent, WorkspaceService.putWorkspaceChallenge.
   * Data: the loaded challenge with one transform.
   */
  it('adds and removes transforms', async () => {
    const { fixture, workspaceApi, user } = await renderEditor();
    await load(fixture);

    await user.click(screen.getByRole('button', { name: 'Add Transform' }));
    const keys = screen.getAllByLabelText('transform key');
    expect(keys).toHaveLength(2);
    expect(keys[1]).toHaveValue('');
    await user.type(keys[1], 'pin');
    await user.type(screen.getAllByLabelText('transform value')[1], 'int');

    const firstRow = keys[0].parentElement as HTMLElement;
    await confirm(user, firstRow, 'Remove');
    expect(screen.getAllByLabelText('transform key')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Save your challenge configuration.' }));
    expect(workspaceApi.putWorkspaceChallenge.mock.calls[0][1].transforms).toEqual([{ key: 'pin', value: 'int' }]);
  });

  /**
   * Verifies: the transform help button toggles the list of transform types, and only shows while there are transforms.
   * Interacts with: ButtonsModule btnCheckbox, real ConfirmButtonComponent.
   * Data: the loaded challenge with one transform, then that transform removed.
   */
  it('shows transform examples on request', async () => {
    const { fixture, user } = await renderEditor();
    await load(fixture);
    expect(screen.queryByText(/yields 8 hex characters/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show transform type examples.' }));
    expect(screen.getByText(/hex — yields 8 hex characters/)).toBeInTheDocument();

    await confirm(user, screen.getByLabelText('transform key').parentElement as HTMLElement, 'Remove');
    expect(screen.queryByRole('button', { name: 'Show transform type examples.' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: Clone adds a copy of a variant, Add Variant adds a blank one, and Remove (after Confirm) deletes one.
   * Interacts with: real ChallengeFormService.mapVariant, VariantFormStub inputs, real ConfirmButtonComponent.
   * Data: the loaded challenge with variants "First" and "Second".
   */
  it('clones, adds and removes variants', async () => {
    const { fixture, user } = await renderEditor();
    await load(fixture);

    await user.click(within(variantBlock(1)).getByRole('button', { name: 'Clone' }));
    expect(variants(fixture).map((v) => v.form.value.text)).toEqual(['First', 'Second', 'First']);
    expect(variants(fixture)[2].form.value).toEqual(variants(fixture)[0].form.value);
    expect(variants(fixture)[2].form).not.toBe(variants(fixture)[0].form);

    await user.click(screen.getByRole('button', { name: 'Add Variant' }));
    expect(variants(fixture).map((v) => v.form.value.text)).toEqual(['First', 'Second', 'First', null]);
    expect(variants(fixture)[3].form.value.sections).toHaveLength(1);

    await confirm(user, variantBlock(2), 'Remove');
    expect(variants(fixture).map((v) => v.form.value.text)).toEqual(['First', 'First', null]);
    expect(variants(fixture).map((v) => v.index)).toEqual([0, 1, 2]);
  });

  /**
   * Verifies: Show Variant Detail turns detail on for every variant and is remembered in local settings; a variant's own Detail turns on only that one.
   * Interacts with: VariantFormStub detail input, real ConfigService (local, updateLocal).
   * Data: the loaded challenge with two variants.
   */
  it('toggles variant detail for all variants or one', async () => {
    const { fixture, user } = await renderEditor();
    await load(fixture);

    await user.click(within(variantBlock(2)).getByRole('button', { name: 'Detail' }));
    expect(variants(fixture).map((v) => v.detail === true)).toEqual([false, true]);

    await user.click(screen.getByRole('button', { name: 'Show Variant Detail' }));
    expect(variants(fixture).map((v) => v.detail === true)).toEqual([true, true]);
    expect(TestBed.inject(ConfigService).local.detail).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Show Variant Detail' }));
    expect(variants(fixture).map((v) => v.detail === true)).toEqual([false, true]);
    expect(TestBed.inject(ConfigService).local.detail).toBe(false);
  });

  /**
   * Verifies: variant detail starts on when the local settings say so, and the setting is written back when the editor closes.
   * Interacts with: ConfigService stub (local.detail, updateLocal).
   * Data: local settings { detail: true }; the fixture destroyed.
   */
  it('restores and stores the variant detail setting', async () => {
    const config = {
      embeddedMonacoOptions: {
        language: 'markdown', lineNumbers: 'off', minimap: { enabled: false }, quickSuggestions: false, wordWrap: 'on',
        scrollBeyondLastLine: false, automaticLayout: true, linkedEditing: true, fixedOverflowWidgets: true,
      },
      local: { detail: true },
      updateLocal: vi.fn(),
    } satisfies Pick<ConfigService, 'embeddedMonacoOptions' | 'local' | 'updateLocal'>;
    const { fixture } = await renderEditor({ config });
    await load(fixture);

    expect(variants(fixture).map((v) => v.detail === true)).toEqual([true, true]);

    fixture.destroy();
    expect(config.updateLocal).toHaveBeenCalledWith({ detail: true });
  });

  /**
   * Verifies: a workspace with no challenge yet opens with one blank variant to fill in.
   * Interacts with: WorkspaceService.getWorkspaceChallenge, real ChallengeFormService.mapToForm.
   * Data: getWorkspaceChallenge returns { variants: [] }.
   */
  it('starts a new challenge with one blank variant', async () => {
    const { fixture } = await renderEditor({ spec: { variants: [] } });
    await load(fixture);

    expect(screen.queryByLabelText('transform key')).not.toBeInTheDocument();
    expect(variants(fixture)).toHaveLength(1);
    expect(variants(fixture)[0].form.value.sections[0].questions).toHaveLength(1);
    expect(textEditor(fixture).value).toBe('');
  });
});
