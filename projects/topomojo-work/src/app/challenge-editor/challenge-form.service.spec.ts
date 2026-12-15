// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { UntypedFormArray } from '@angular/forms';
import { ChallengeSpec, SectionSpec } from '../api/gen/models';
import { ChallengeFormService } from './challenge-form.service';

describe('ChallengeFormService', () => {
  let svc: ChallengeFormService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(ChallengeFormService);
  });

  const challenge: ChallengeSpec = {
    text: 'Find the flag.',
    customizeScript: { image: 'alpine', script: 'echo hi' },
    gradeScript: { image: 'python', script: 'grade.py' },
    transforms: [{ key: 'flag', value: 'hex:8' }],
    variants: [{
      text: 'Variant one',
      iso: { file: 'ws-1/tools.iso', targets: 'kali', downloadable: true },
      sections: [{
        name: 'Recon',
        text: 'Look around.',
        preReqTotal: 10,
        questions: [{ text: 'Flag?', answer: '##flag##', example: 'abcd1234', hint: 'hex', penalty: 0.1, grader: 'matchAny', weight: 50, hidden: true }],
      }],
    }],
  };

  /**
   * Verifies: a challenge maps to a form whose value carries every field of the challenge, variant, section and question.
   * Interacts with: ChallengeFormService.mapToForm (and mapTransform, mapVariant, mapQuestionSet, mapQuestion through it).
   * Data: a challenge with scripts, one transform, and one variant with an ISO and one section of one question.
   */
  it('maps a challenge to a form with all of its values', () => {
    const form = svc.mapToForm(challenge);

    expect(form.value).toEqual({
      text: 'Find the flag.',
      customizeScript: { image: 'alpine', script: 'echo hi' },
      gradeScript: { image: 'python', script: 'grade.py' },
      transforms: [{ key: 'flag', value: 'hex:8' }],
      variants: [{
        text: 'Variant one',
        iso: { file: 'ws-1/tools.iso', targets: 'kali', downloadable: true },
        sections: [{
          name: 'Recon',
          text: 'Look around.',
          preReqTotal: 10,
          preReqPrevSection: 0,
          questions: [{ text: 'Flag?', answer: '##flag##', example: 'abcd1234', hint: 'hex', penalty: 0.1, grader: 'matchAny', weight: 50, hidden: true }],
        }],
      }],
    });
    expect(form.valid).toBe(true);
  });

  /**
   * Verifies: no challenge, or one with an empty variant list, maps to one variant with one section holding one blank question.
   * Interacts with: ChallengeFormService.mapToForm.
   * Data: null, and a challenge with `variants: []` and text.
   */
  it.each([
    ['no challenge', undefined],
    ['a challenge with no variants', { text: 'dropped', variants: [] }],
  ])('starts %s with one blank variant', (_case, spec) => {
    const form = svc.mapToForm(spec);

    expect(form.value).toEqual({
      text: null,
      customizeScript: null,
      gradeScript: null,
      transforms: [],
      variants: [{
        text: null,
        iso: { file: null, targets: null, downloadable: null },
        sections: [{
          name: null, text: null, preReqTotal: 0, preReqPrevSection: 0,
          questions: [{ text: null, answer: null, example: null, hint: null, penalty: 0, grader: 'match', weight: 0, hidden: false }],
        }],
      }],
    });
  });

  /**
   * Verifies: a challenge whose variant list is missing (not empty) maps to a form with no variants (current behavior).
   * Interacts with: ChallengeFormService.mapToForm.
   * Data: a challenge with text and no `variants` member.
   */
  it('maps a challenge without a variants member to no variants', () => {
    const form = svc.mapToForm({ text: 'only text' });

    expect(form.value.text).toBe('only text');
    expect(form.value.variants).toEqual([]);
  });

  /**
   * Verifies: a transform maps to a key/value group that requires both; a new one is blank and invalid.
   * Interacts with: ChallengeFormService.mapTransform.
   * Data: { key: 'flag', value: 'hex:8' }, and no transform.
   */
  it('maps a transform to a required key and value', () => {
    expect(svc.mapTransform({ key: 'flag', value: 'hex:8' }).value).toEqual({ key: 'flag', value: 'hex:8' });

    const blank = svc.mapTransform();
    expect(blank.value).toEqual({ key: '', value: '' });
    expect(blank.get('key')?.hasError('required')).toBe(true);
    expect(blank.get('value')?.hasError('required')).toBe(true);
  });

  /**
   * Verifies: a new variant starts with one section of one blank question, while a given variant with no sections keeps none.
   * Interacts with: ChallengeFormService.mapVariant.
   * Data: no variant; then { text: 'x' }.
   */
  it('maps a new variant to one blank question set', () => {
    const fresh = svc.mapVariant();
    expect((fresh.get('sections') as UntypedFormArray).length).toBe(1);
    expect((fresh.get('sections.0.questions') as UntypedFormArray).length).toBe(1);

    const bare = svc.mapVariant({ text: 'x' });
    expect(bare.value).toEqual({ text: 'x', iso: { file: null, targets: null, downloadable: null }, sections: [] });
  });

  /**
   * Verifies: a question set maps its name, text and prerequisite total; a new one starts with one blank question and zero prerequisites.
   * Interacts with: ChallengeFormService.mapQuestionSet.
   * Data: { name: 'Recon', text: 'Look', preReqTotal: 5, questions: [] }, and no set.
   */
  it('maps a question set with its prerequisites', () => {
    expect(svc.mapQuestionSet({ name: 'Recon', text: 'Look', preReqTotal: 5, questions: [] }).value).toEqual({
      name: 'Recon', text: 'Look', preReqTotal: 5, preReqPrevSection: 0, questions: [],
    });

    const fresh = svc.mapQuestionSet();
    expect(fresh.value.preReqTotal).toBe(0);
    expect(fresh.value.preReqPrevSection).toBe(0);
    expect((fresh.get('questions') as UntypedFormArray).length).toBe(1);
  });

  /**
   * Verifies: the previous-section prerequisite the API sends is read into the form.
   * Interacts with: ChallengeFormService.mapQuestionSet.
   * Data: a section as GET api/challenge/{id} returns it, with preReqPrevSection 30.
   */
  it('loads the previous-section prerequisite', () => {
    const fromApi: SectionSpec = { name: 'Two', preReqTotal: 10, preReqPrevSection: 30, questions: [] };

    expect(svc.mapQuestionSet(fromApi).value.preReqPrevSection).toBe(30);
  });

  /**
   * Verifies: the previous-section prerequisite accepts zero or more, fractions included (the API compares it with
   * the scored share of the challenge's weight, from 0 to 1).
   * Interacts with: ChallengeFormService.mapQuestionSet (the Validators.min on the field).
   * Data: -5, 0, 0.5 and 1.
   */
  it.each([
    [-5, false],
    [0, true],
    [0.5, true],
    [1, true],
  ])('accepts %s in the previous-section prerequisite: %s', (value, valid) => {
    const set = svc.mapQuestionSet();

    set.patchValue({ preReqPrevSection: value });

    expect(set.get('preReqPrevSection')?.valid).toBe(valid);
  });

  /**
   * Verifies: the total prerequisite accepts any value, digits or not (current behavior).
   * Interacts with: ChallengeFormService.mapQuestionSet (the Validators.pattern on the field).
   * Data: a new question set with the field set to "abc".
   */
  it('accepts any text in the total prerequisite (current behavior)', () => {
    const set = svc.mapQuestionSet();

    set.patchValue({ preReqTotal: 'abc' });

    // Current behavior.
    expect(set.get('preReqTotal')?.valid).toBe(true);
  });

  /**
   * Verifies: a new question defaults to the match grader, zero weight and penalty, visible, and requires text and answer.
   * Interacts with: ChallengeFormService.mapQuestion.
   * Data: no question.
   */
  it('maps a new question with defaults and required text and answer', () => {
    const q = svc.mapQuestion();

    expect(q.value).toEqual({ text: null, answer: null, example: null, hint: null, penalty: 0, grader: 'match', weight: 0, hidden: false });
    expect(q.get('text')?.hasError('required')).toBe(true);
    expect(q.get('answer')?.hasError('required')).toBe(true);
    expect(q.valid).toBe(false);
  });

  /**
   * Verifies: a negative weight or penalty makes a question invalid.
   * Interacts with: ChallengeFormService.mapQuestion (Validators.min(0)).
   * Data: a question with text and answer, then weight -1, then penalty -0.5.
   */
  it('rejects a negative weight or penalty', () => {
    const q = svc.mapQuestion({ text: 'Q', answer: 'A' });
    expect(q.valid).toBe(true);

    q.patchValue({ weight: -1 });
    expect(q.get('weight')?.hasError('min')).toBe(true);

    q.patchValue({ weight: 1, penalty: -0.5 });
    expect(q.get('penalty')?.hasError('min')).toBe(true);
  });
});
