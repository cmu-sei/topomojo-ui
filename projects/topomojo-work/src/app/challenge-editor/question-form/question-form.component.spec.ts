// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { UntypedFormBuilder } from '@angular/forms';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { SectionSpec } from '../../api/gen/models';
import { renderComponent } from '../../test-utils/render-component';
import { ConfirmButtonComponent } from '../../utility/confirm-button/confirm-button.component';
import { ChallengeFormService } from '../challenge-form.service';
import { QuestionFormComponent } from './question-form.component';

const SECTION: SectionSpec = {
  name: 'Recon',
  preReqTotal: 20,
  prereqPrevSection: 10,
  questions: [
    { text: 'First?', answer: 'one', weight: 10, penalty: 0, grader: 'match', example: 'e.g. one' },
    { text: 'Second?', answer: 'two', weight: 20, penalty: 0.1, grader: 'matchAny' },
    { text: 'Third?', answer: 'three', weight: 30, penalty: 0, grader: 'match', hidden: true },
  ],
};

describe('QuestionFormComponent', () => {
  async function renderForm(inputs: { section?: SectionSpec; index?: number; vindex?: number; more?: boolean } = {}) {
    // The parent (variant form) builds the set's form with the same service the component uses.
    const form = new ChallengeFormService(new UntypedFormBuilder()).mapQuestionSet(structuredClone(inputs.section ?? SECTION));
    const user = userEvent.setup();
    const result = await renderComponent(QuestionFormComponent, {
      declarations: [ConfirmButtonComponent],
      imports: [FontAwesomeModule, ButtonsModule],
      componentInputs: { form, index: inputs.index ?? 1, vindex: inputs.vindex ?? 0, more: inputs.more ?? false },
    });
    return { ...result, form, user };
  }

  function questionBlock(n: number): HTMLElement {
    return screen.getByText(`Q.${n}`).closest('.question-div') as HTMLElement;
  }

  function texts(form: { value: { questions: { text: string }[] } }): string[] {
    return form.value.questions.map((q) => q.text);
  }

  /**
   * Verifies: the component mounts with a question set form from the parent.
   * Interacts with: getDefaultProviders, real ChallengeFormService.
   * Data: a new question set (one blank question).
   */
  it('renders with the default test providers', async () => {
    const form = new ChallengeFormService(new UntypedFormBuilder()).mapQuestionSet();
    const { fixture } = await renderComponent(QuestionFormComponent, {
      declarations: [ConfirmButtonComponent],
      imports: [FontAwesomeModule, ButtonsModule],
      componentInputs: { form },
    });

    expect(fixture.componentInstance).toBeInstanceOf(QuestionFormComponent);
    expect(screen.getByText('Q.1')).toBeInTheDocument();
  });

  /**
   * Verifies: each question shows its number, text and answer in fields labelled for this variant, set and question.
   * Interacts with: ReactiveForms (formArrayName, formControlName), the label/id pairs.
   * Data: a set of three questions at variant 2, set 1.
   */
  it('shows each question with its text and answer', async () => {
    const { fixture } = await renderForm({ vindex: 2, index: 1 });

    expect(screen.getAllByText(/^Q\.\d$/).map((l) => l.textContent)).toEqual(['Q.1', 'Q.2', 'Q.3']);
    expect(screen.getAllByLabelText('Question').map((f) => (f as HTMLTextAreaElement).value)).toEqual(['First?', 'Second?', 'Third?']);
    expect(screen.getAllByLabelText('Answer').map((f) => (f as HTMLInputElement).value)).toEqual(['one', 'two', 'three']);
    expect(fixture.nativeElement.querySelector('textarea').id).toBe('text-input2.1.0');
  });

  /**
   * Verifies: question edits write to the set's form, including the answer.
   * Interacts with: ReactiveForms.
   * Data: the second question's answer replaced with "2".
   */
  it('writes question edits to the form', async () => {
    const { form, user } = await renderForm();

    const answer = screen.getAllByLabelText('Answer')[1];
    await user.clear(answer);
    await user.type(answer, '2');

    expect(form.value.questions[1].answer).toBe('2');
  });

  /**
   * Verifies: the prerequisite fields show only in detail mode and only for sets after the first.
   * Interacts with: the more and index inputs.
   * Data: set index 1 with detail, index 1 without detail, and index 0 with detail.
   */
  it.each([
    { index: 1, more: true, visible: true },
    { index: 1, more: false, visible: false },
    { index: 0, more: true, visible: false },
  ])('shows the prerequisites for set $index with detail $more: $visible', async ({ index, more, visible }) => {
    await renderForm({ index, more });

    const total = screen.getByLabelText('Prerequisite Total Weight');
    const prev = screen.getByLabelText('Prerequisite Prev. Section Weight');
    if (visible) {
      expect(total).toBeVisible();
      expect(prev).toBeVisible();
    } else {
      expect(total).not.toBeVisible();
      expect(prev).not.toBeVisible();
    }
    expect(total).toHaveValue(20);
  });

  /**
   * Verifies: the per-question detail fields (hidden, grader, weight, penalty, example) show only in detail mode, with the question's values.
   * Interacts with: the more input, ButtonsModule btnRadio (formControlName grader).
   * Data: the three-question set without, then with, detail.
   */
  it('shows question detail only in detail mode', async () => {
    const { fixture } = await renderForm({ more: false });
    expect(screen.getAllByLabelText('Weight')[0]).not.toBeVisible();

    fixture.componentRef.setInput('more', true);
    fixture.detectChanges();

    expect(screen.getAllByLabelText('Weight').map((f) => (f as HTMLInputElement).valueAsNumber)).toEqual([10, 20, 30]);
    expect(screen.getAllByLabelText('Penalty').map((f) => (f as HTMLInputElement).valueAsNumber)).toEqual([0, 0.1, 0]);
    expect(screen.getAllByLabelText('Example')[0]).toHaveValue('e.g. one');
    expect(screen.getAllByLabelText('Hidden').map((f) => (f as HTMLInputElement).checked)).toEqual([false, false, true]);
    expect(within(questionBlock(2)).getByText('MatchAny')).toHaveClass('active');
    expect(within(questionBlock(1)).getByText('Match')).toHaveClass('active');
  });

  /**
   * Verifies: picking a grader writes it to the question, and hovering a grader explains it.
   * Interacts with: ButtonsModule btnRadio, the hover tips.
   * Data: the first question, MatchAll clicked; then MatchAlpha hovered.
   */
  it('sets the grader and explains each one on hover', async () => {
    const { form, user } = await renderForm({ more: true });
    const block = questionBlock(1);

    await user.click(within(block).getByText('MatchAll'));
    expect(form.value.questions[0].grader).toBe('matchAll');
    expect(within(block).getByText('MatchAll — match all of the pipe-delimited answers, regardless of order')).toBeInTheDocument();

    await user.hover(within(block).getByText('MatchAlpha'));
    expect(within(block).getByText('MatchAlpha — match answer exactly after stripping any symbols')).toBeInTheDocument();
    expect(within(block).queryByText(/MatchAll —/)).not.toBeInTheDocument();
  });

  /**
   * Verifies: hovering the weight and penalty fields explains them, and a penalty above a positive weight shows a warning.
   * Interacts with: the hover tips, the penalty warning.
   * Data: the first question (weight 10) with penalty set to 15.
   */
  it('explains weight and penalty and warns when the penalty exceeds the weight', async () => {
    const { user } = await renderForm({ more: true });
    const block = questionBlock(1);

    await user.hover(within(block).getByLabelText('Weight'));
    expect(within(block).getByText(/Percentage of challenge total for this question/)).toBeInTheDocument();
    expect(within(block).queryByText(/Penalty exceeds weight/)).not.toBeInTheDocument();

    const penalty = within(block).getByLabelText('Penalty');
    await user.clear(penalty);
    await user.type(penalty, '15');
    await user.hover(penalty);

    expect(within(block).getByText(/Fraction of this question's mark deducted/)).toBeInTheDocument();
    expect(within(block).getByText('⚠️ Penalty exceeds weight - may result in negative scores after multiple wrong attempts.')).toBeInTheDocument();
  });

  /**
   * Verifies: Add Question appends a blank question and Remove (after Confirm) deletes one.
   * Interacts with: real ChallengeFormService.mapQuestion, real ConfirmButtonComponent.
   * Data: the three-question set.
   */
  it('adds and removes questions', async () => {
    const { form, user } = await renderForm();

    await user.click(screen.getByRole('button', { name: 'Add Question' }));
    expect(texts(form)).toEqual(['First?', 'Second?', 'Third?', null]);
    expect(screen.getByText('Q.4')).toBeInTheDocument();

    await user.click(within(questionBlock(2)).getByRole('button', { name: 'Remove' }));
    await user.click(within(questionBlock(2)).getByRole('button', { name: 'Confirm' }));
    expect(texts(form)).toEqual(['First?', 'Third?', null]);
  });

  /**
   * Verifies: Move Down and Move Up swap a question with its neighbour.
   * Interacts with: the move buttons.
   * Data: the three-question set; the first moved down, then the third moved up.
   */
  it('moves questions up and down', async () => {
    const { form, user } = await renderForm();

    await user.click(within(questionBlock(1)).getByRole('button', { name: 'Move Down' }));
    expect(texts(form)).toEqual(['Second?', 'First?', 'Third?']);

    await user.click(within(questionBlock(3)).getByRole('button', { name: 'Move Up' }));
    expect(texts(form)).toEqual(['Second?', 'Third?', 'First?']);
    expect(screen.getAllByLabelText('Question').map((f) => (f as HTMLTextAreaElement).value)).toEqual(['Second?', 'Third?', 'First?']);
  });

  /**
   * Verifies: Move Down on the last question leaves the order alone.
   * Interacts with: the move buttons.
   * Data: the three-question set; the third moved down.
   */
  it('keeps the last question last when it is moved down', async () => {
    const { form, user } = await renderForm();

    await user.click(within(questionBlock(3)).getByRole('button', { name: 'Move Down' }));

    expect(texts(form)).toEqual(['First?', 'Second?', 'Third?']);
  });

  /**
   * Verifies: Move Up on the first question moves it to just before the last question (current behavior).
   * Interacts with: the move buttons (FormArray.insert at index -1).
   * Data: the three-question set; the first moved up.
   */
  it('moves the first question before the last when it is moved up', async () => {
    const { form, user } = await renderForm();

    await user.click(within(questionBlock(1)).getByRole('button', { name: 'Move Up' }));

    // Current behavior; see the defects list.
    expect(texts(form)).toEqual(['Second?', 'First?', 'Third?']);
  });
});
