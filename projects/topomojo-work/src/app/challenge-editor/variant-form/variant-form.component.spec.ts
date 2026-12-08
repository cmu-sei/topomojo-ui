// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ComponentFixture } from '@angular/core/testing';
import { UntypedFormBuilder, UntypedFormGroup } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { IsoFile, VariantSpec } from '../../api/gen/models';
import { FakeMonacoEditorComponent } from '../../test-utils/fake-monaco-editor';
import { renderComponent } from '../../test-utils/render-component';
import { ConfirmButtonComponent } from '../../utility/confirm-button/confirm-button.component';
import { ChallengeFormService } from '../challenge-form.service';
import { VariantFormComponent } from './variant-form.component';

@Component({ selector: 'app-question-form', template: '', standalone: false })
class QuestionFormStub {
  @Input() form!: UntypedFormGroup;
  @Input() index = 0;
  @Input() vindex = 0;
  @Input() more = false;
}

@Component({ selector: 'app-iso-selector', template: '', standalone: false })
class IsoSelectorStub {
  @Input() guid = '';
  @Input() collapsed = false;
  @Input() canDelete = false;
  @Input() showWorkspaceContext = false;
  @Output() added = new EventEmitter<IsoFile>();
  @Output() deleted = new EventEmitter<IsoFile>();
}

const VARIANT: VariantSpec = {
  text: 'Variant notes',
  iso: { file: 'ws-1/tools/kit.iso', targets: 'kali win10', downloadable: false },
  sections: [
    { name: 'Recon', text: 'Look around.', questions: [{ text: 'Q1', answer: 'A1', weight: 0 }] },
    { name: 'Exploit', text: 'Break in.', questions: [{ text: 'Q2', answer: 'A2', weight: 0 }] },
  ],
};

describe('VariantFormComponent', () => {
  async function renderForm(inputs: { variant?: VariantSpec; detail?: boolean; index?: number } = {}) {
    // The parent builds the form with the same service the component uses.
    const form = new ChallengeFormService(new UntypedFormBuilder()).mapVariant(structuredClone(inputs.variant ?? VARIANT));
    const user = userEvent.setup();
    const result = await renderComponent(VariantFormComponent, {
      declarations: [FakeMonacoEditorComponent, QuestionFormStub, IsoSelectorStub, ConfirmButtonComponent],
      imports: [FontAwesomeModule, ButtonsModule, TooltipModule],
      componentInputs: { form, index: inputs.index ?? 1, detail: inputs.detail ?? false, guid: 'ws-1' },
    });
    await result.fixture.whenStable();
    return { ...result, form, user };
  }

  function editors(fixture: ComponentFixture<VariantFormComponent>): Map<string, FakeMonacoEditorComponent> {
    return new Map(fixture.debugElement.queryAll(By.directive(FakeMonacoEditorComponent))
      .map((d) => [d.nativeElement.id as string, d.componentInstance as FakeMonacoEditorComponent]));
  }

  function questionForms(fixture: ComponentFixture<VariantFormComponent>): QuestionFormStub[] {
    return fixture.debugElement.queryAll(By.directive(QuestionFormStub)).map((d) => d.componentInstance);
  }

  function setRow(name: string): HTMLElement {
    return screen.getByDisplayValue(name).parentElement as HTMLElement;
  }

  /** The markdown block around an editor, found by the editor's id (ids contain dots, so no CSS id selector). */
  function editorBlock(fixture: ComponentFixture<VariantFormComponent>, id: string): HTMLElement {
    return fixture.debugElement.queryAll(By.directive(FakeMonacoEditorComponent))
      .find((d) => d.nativeElement.id === id)!.nativeElement.parentElement;
  }

  /**
   * A set's icon buttons, in template order. They have no accessible name (only an ngx-bootstrap tooltip),
   * so they are found by position; see 'leaves the question set icon buttons without an accessible name'.
   */
  function setButtons(name: string) {
    const [up, down, details, clone] = within(within(setRow(name)).getByRole('group', { name: 'Variant buttons' })).getAllByRole('button');
    return { up, down, details, clone };
  }

  /**
   * Verifies: the component mounts with its own blank variant form when the parent passes none.
   * Interacts with: getDefaultProviders, real ChallengeFormService and ConfigService.
   * Data: no inputs (the default form has no question sets).
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(VariantFormComponent, {
      declarations: [FakeMonacoEditorComponent, QuestionFormStub, IsoSelectorStub, ConfirmButtonComponent],
      imports: [FontAwesomeModule, ButtonsModule, TooltipModule],
    });

    expect(fixture.componentInstance).toBeInstanceOf(VariantFormComponent);
    expect(screen.queryAllByLabelText('question set name')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Add Question Set' })).toBeInTheDocument();
  });

  /**
   * Verifies: the variant's markdown, ISO file name, targets and downloadable state show, and each section's editor holds its text.
   * Interacts with: FakeMonacoEditorComponent (formControlName, ids), IsoSelectorStub guid input.
   * Data: a variant with an ISO at ws-1/tools/kit.iso and two sections; index 1; detail on.
   */
  it('shows the variant settings and section markdown', async () => {
    const { fixture } = await renderForm({ detail: true });

    const byId = editors(fixture);
    expect([...byId.keys()]).toEqual(['variant-1-editor', 'section-1.0-editor', 'section-1.1-editor']);
    expect(byId.get('variant-1-editor')?.editor?.getValue()).toBe('Variant notes');
    expect(byId.get('section-1.1-editor')?.editor?.getValue()).toBe('Break in.');
    expect(byId.get('variant-1-editor')?.options).toEqual(expect.objectContaining({ language: 'markdown' }));
    expect(fixture.nativeElement.querySelector('#iso-input-1')).toHaveTextContent(/^kit\.iso$/);
    expect(screen.getByLabelText('vm target list')).toHaveValue('kali win10');
    expect(screen.getByLabelText('toggle iso downloadable')).not.toHaveClass('active');
    expect(fixture.debugElement.query(By.directive(IsoSelectorStub)).componentInstance.guid).toBe('ws-1');
    expect(screen.getAllByLabelText('question set name').map((i) => (i as HTMLInputElement).value)).toEqual(['Recon', 'Exploit']);
  });

  /**
   * Verifies: without detail the variant markdown, the ISO settings and the section markdown are hidden; with detail they show.
   * Interacts with: the detail input.
   * Data: the two-section variant with detail off, then on.
   */
  it('hides the variant detail unless detail is on', async () => {
    const { fixture } = await renderForm({ detail: false });
    const byId = editors(fixture);

    expect(byId.get('variant-1-editor')?.editor).toBeDefined();
    expect(editorBlock(fixture, 'variant-1-editor')).not.toBeVisible();
    expect(screen.getByLabelText('vm target list')).not.toBeVisible();
    expect(editorBlock(fixture, 'section-1.0-editor')).not.toBeVisible();
    expect(questionForms(fixture).map((q) => q.more === true)).toEqual([false, false]);

    fixture.componentRef.setInput('detail', true);
    fixture.detectChanges();
    expect(screen.getByLabelText('vm target list')).toBeVisible();
    expect(editorBlock(fixture, 'section-1.0-editor')).toBeVisible();
    expect(questionForms(fixture).map((q) => q.more === true)).toEqual([true, true]);
  });

  /**
   * Verifies: typing in the variant and section editors updates the variant form.
   * Interacts with: FakeMonacoEditor.type through the value accessor.
   * Data: "New " typed at the start of the variant markdown and of section 2's markdown.
   */
  it('writes editor changes to the form', async () => {
    const { fixture, form } = await renderForm({ detail: true });
    const byId = editors(fixture);

    byId.get('variant-1-editor')!.editor!.type('New ');
    byId.get('section-1.1-editor')!.editor!.type('New ');

    expect(form.value.text).toBe('New Variant notes');
    expect(form.value.sections[1].text).toBe('New Break in.');
  });

  /**
   * Verifies: an ISO picked in the selector is set on the variant and shown by file name; Remove clears it.
   * Interacts with: IsoSelectorStub added output.
   * Data: the selector emits { path: 'ws-1/other.iso' }.
   */
  it('sets and clears the variant ISO', async () => {
    const { fixture, form, user } = await renderForm({ detail: true });

    fixture.debugElement.query(By.directive(IsoSelectorStub)).componentInstance.added.emit({ path: 'ws-1/other.iso', display: 'other.iso' });
    fixture.detectChanges();
    expect(form.value.iso.file).toBe('ws-1/other.iso');
    expect(fixture.nativeElement.querySelector('#iso-input-1')).toHaveTextContent(/^other\.iso$/);

    await user.click(screen.getByRole('button', { name: 'Remove the currently selected ISO from this variant.' }));
    expect(form.value.iso.file).toBe('');
    expect(fixture.nativeElement.querySelector('#iso-input-1')).toHaveTextContent(/^$/);
  });

  /**
   * Verifies: the targets field and the downloadable toggle write to the variant's ISO settings.
   * Interacts with: ReactiveForms, ButtonsModule btnCheckbox (formControlName).
   * Data: targets replaced with "kali", downloadable toggled on.
   */
  it('edits the ISO targets and the downloadable flag', async () => {
    const { form, user } = await renderForm({ detail: true });

    const targets = screen.getByLabelText('vm target list');
    await user.clear(targets);
    await user.type(targets, 'kali');
    await user.click(screen.getByLabelText('toggle iso downloadable'));

    expect(form.value.iso).toEqual({ file: 'ws-1/tools/kit.iso', targets: 'kali', downloadable: true });
    expect(screen.getByLabelText('toggle iso downloadable')).toHaveClass('active');
  });

  /**
   * Verifies: each question set gets a question form with the set's form, the variant index, its own index and the detail flag.
   * Interacts with: QuestionFormStub inputs.
   * Data: the two-section variant at index 1, detail off.
   */
  it('passes each question set to a question form', async () => {
    const { fixture, form } = await renderForm();

    const [first, second] = questionForms(fixture);
    expect(first.form).toBe(form.get('sections.0'));
    expect(second.form).toBe(form.get('sections.1'));
    expect([first.vindex, second.vindex]).toEqual([1, 1]);
    expect([first.index, second.index]).toEqual([0, 1]);
  });

  /**
   * Verifies: a set's detail button shows that set's markdown and turns on detail for its questions only.
   * Interacts with: ButtonsModule btnCheckbox, QuestionFormStub more input.
   * Data: the two-section variant, detail off; section 2's detail toggled.
   */
  it('shows one question set in detail', async () => {
    const { fixture, user } = await renderForm();

    await user.click(setButtons('Exploit').details);

    expect(questionForms(fixture).map((q) => q.more === true)).toEqual([false, true]);
    expect(editorBlock(fixture, 'section-1.1-editor')).toBeVisible();
    expect(editorBlock(fixture, 'section-1.0-editor')).not.toBeVisible();
  });

  /**
   * Verifies: a set can move down but not up from the top, and up but not down from the bottom; moving reorders the form.
   * Interacts with: the move buttons (disabled state, click).
   * Data: sets Recon, Exploit; Recon moved down.
   */
  it('reorders question sets', async () => {
    const { form, user } = await renderForm();
    expect(setButtons('Recon').up).toBeDisabled();
    expect(setButtons('Exploit').down).toBeDisabled();

    await user.click(setButtons('Recon').down);

    expect(form.value.sections.map((s: { name: string }) => s.name)).toEqual(['Exploit', 'Recon']);
    expect(screen.getAllByLabelText('question set name').map((i) => (i as HTMLInputElement).value)).toEqual(['Exploit', 'Recon']);
    expect(setButtons('Recon').up).toBeEnabled();
  });

  /**
   * Verifies: Clone appends a copy of a set, Add Question Set appends a blank set with one question, Remove (after Confirm) deletes a set.
   * Interacts with: real ChallengeFormService.mapQuestionSet, real ConfirmButtonComponent.
   * Data: sets Recon, Exploit.
   */
  it('clones, adds and removes question sets', async () => {
    const { form, user } = await renderForm();

    await user.click(setButtons('Recon').clone);
    expect(form.value.sections.map((s: { name: string }) => s.name)).toEqual(['Recon', 'Exploit', 'Recon']);
    expect(form.value.sections[2]).toEqual(form.value.sections[0]);

    await user.click(screen.getByRole('button', { name: 'Add Question Set' }));
    expect(form.value.sections).toHaveLength(4);
    expect(form.value.sections[3].questions).toHaveLength(1);
    expect(screen.getAllByLabelText('question set name')[3]).toHaveAttribute('placeholder', 'Question Set 4');

    await user.click(within(setRow('Exploit')).getByRole('button', { name: 'Remove' }));
    await user.click(within(setRow('Exploit')).getByRole('button', { name: 'Confirm' }));
    expect(form.value.sections.map((s: { name: string }) => s.name)).toEqual(['Recon', 'Recon', null]);
  });

  /**
   * Verifies: a question set's move, detail and clone buttons carry only an icon and a tooltip, so they have no accessible name (current behavior).
   * Interacts with: the set's button group.
   * Data: the Recon set.
   */
  it('leaves the question set icon buttons without an accessible name', async () => {
    await renderForm();

    const group = within(setRow('Recon')).getByRole('group', { name: 'Variant buttons' });

    // Current behavior; see the defects list.
    expect(within(group).getAllByRole('button', { name: '' })).toHaveLength(4);
  });

  /**
   * Verifies: the weight warning shows the reachable and unreachable share when every question is weighted below a full score, and is absent otherwise.
   * Interacts with: the weightCoverageWarning text in the template.
   * Data: question weights per row, across two sets (0-1 and 0-100 scales, a weight-0 question, over 100, non-numbers).
   */
  it.each([
    { weights: [30, 30], shown: 60 },
    { weights: [0.2, 0.3], shown: 50 },
    { weights: [0.5, 0.25], shown: 75 },
    { weights: [50, 50], shown: null },
    { weights: [1], shown: null },
    { weights: [150, 20], shown: null },
    { weights: [30, 0], shown: null },
  ])('warns about unreachable score for weights $weights', async ({ weights, shown }) => {
    const variant: VariantSpec = {
      sections: [
        { name: 'A', questions: [{ text: 'q', answer: 'a', weight: weights[0] }] },
        { name: 'B', questions: weights.slice(1).map((weight) => ({ text: 'q', answer: 'a', weight })) },
      ],
    };

    await renderForm({ variant });

    if (shown === null) {
      expect(screen.queryByText(/Question weights reach only/)).not.toBeInTheDocument();
    } else {
      expect(screen.getByText(/Question weights reach only/)).toHaveTextContent(
        `⚠️ Question weights reach only ${shown}% of this variant's score; the remaining ${100 - shown}% is unreachable. ` +
        `Make the weights sum to 100 (or 1), or set one question's weight to 0 to distribute the remainder.`,
      );
    }
  });

  /**
   * Verifies: the weight warning follows edits to the question weights.
   * Interacts with: the form the parent owns (patched), weightCoverageWarning.
   * Data: weights 50 and 50, then the second changed to 20.
   */
  it('updates the weight warning when a weight changes', async () => {
    const { fixture, form } = await renderForm({ variant: { sections: [{ questions: [{ weight: 50 }, { weight: 50 }] }] } });
    expect(screen.queryByText(/Question weights reach only/)).not.toBeInTheDocument();

    form.get('sections.0.questions.1')?.patchValue({ weight: 20 });
    fixture.detectChanges();

    expect(screen.getByText(/Question weights reach only 70%/)).toBeInTheDocument();
  });
});
