// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertModule } from 'ngx-bootstrap/alert';
import { MarkdownModule } from 'ngx-markdown';
import { Observable, of, throwError } from 'rxjs';
import { renderComponent } from '../test-utils/render-component';
import { ApiStub } from '../test-utils/api-stub';
import { flush } from '../test-utils/unhandled-rx-errors';
import { ChallengeProgressView, ChallengeView, GameState, QuestionView, SectionSubmission, TimeWindow } from '../api/gen/models';
import { GamespaceService } from '../api/gamespace.service';
import { ConfirmButtonComponent } from '../utility/confirm-button/confirm-button.component';
import { ErrorDivComponent } from '../utility/error-div/error-div.component';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { GamespaceQuizComponent } from './gamespace-quiz.component';

const HOUR = 3_600_000;

function question(overrides: Partial<QuestionView> = {}): QuestionView {
  return { text: '', hint: '', answer: '', example: '', weight: 0.25, penalty: 0, isCorrect: false, isGraded: false, ...overrides };
}

function progress(overrides: Partial<ChallengeProgressView> = {}): ChallengeProgressView {
  return {
    attempts: 1,
    maxAttempts: 3,
    maxPoints: 100,
    score: 25,
    text: '',
    nextSectionPreReqThisSection: 0.5,
    nextSectionPreReqTotal: 0,
    variant: {
      text: '',
      totalSectionCount: 2,
      sections: [{
        name: 'Recon',
        text: 'Scan the **network**.',
        preReqTotal: 0,
        preReqPrevSection: 0,
        score: 0.25,
        questions: [
          question({ text: 'Which port is open?', example: '443' }),
          question({ text: 'Which host answers?', answer: '10.0.0.5', isCorrect: true, isGraded: true }),
        ],
      }],
    },
    ...overrides,
  };
}

/** A gamespace whose session started an hour ago (offset 0), or starts or ended an hour from now. */
function gameState(overrides: Partial<GameState> = {}, sessionOffset = 0): GameState {
  const start = new Date(Date.now() - HOUR + sessionOffset * 2 * HOUR);
  const end = new Date(start.valueOf() + 2 * HOUR);
  return {
    id: 'gs-1',
    name: 'Packet Hunt',
    slug: 'packet-hunt',
    audience: '',
    managerId: 'user-1',
    managerName: 'Test User',
    whenCreated: start,
    startTime: start,
    endTime: new Date('0001-01-01T00:00:00Z'),
    expirationTime: end,
    isActive: true,
    players: [],
    vms: [],
    challenge: { text: 'Find what the scanner missed.', attempts: 1, maxAttempts: 3, score: 25, maxPoints: 100 } as ChallengeView,
    session: new TimeWindow(start, end),
    gameOver: sessionOffset > 0,
    ...overrides,
  };
}

describe('GamespaceQuizComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: a state input with no id (nothing to load), which the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(GamespaceQuizComponent, {
      componentInputs: { state: gameState({ id: '' }) },
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(GamespaceQuizComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  async function renderQuiz(state: GameState, api: ApiStub<GamespaceService> = {}) {
    const gamespaceApi = {
      getChallengeProgress: vi.fn((_id: string): Observable<ChallengeProgressView> => of(progress())),
      grade: vi.fn((model: SectionSubmission): Observable<GameState> => of(gameState({ id: model.id }))),
      ...api,
    } satisfies ApiStub<GamespaceService>;
    const result = await renderComponent(GamespaceQuizComponent, {
      declarations: [ConfirmButtonComponent, ErrorDivComponent, CamelspacePipe],
      imports: [CommonModule, FontAwesomeModule, AlertModule, MarkdownModule.forRoot()],
      providers: [{ provide: GamespaceService, useValue: gamespaceApi }],
      componentInputs: { state },
    });
    await settle(result.fixture);
    return { ...result, gamespaceApi, user: userEvent.setup() };
  }

  /** Lets the progress request and then the markdown rendering finish, re-rendering after each. */
  async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await flush();
  }

  /**
   * Verifies: a running gamespace loads the challenge progress and shows the challenge text, the section's
   * name and text, each question with its points, the example answer only where there is one, a read-only
   * field for a correct answer, and Submit for the unfinished section.
   * Interacts with: GamespaceService.getChallengeProgress, ngx-markdown, the real ConfirmButtonComponent.
   * Data: one of two sections, "Recon", with an open question (example 443) and a correct one; 100 points.
   */
  it('shows the questions of the current section with their points', async () => {
    const { gamespaceApi, fixture } = await renderQuiz(gameState());

    expect(gamespaceApi.getChallengeProgress).toHaveBeenCalledExactlyOnceWith('gs-1');
    expect(screen.getByText('Find what the scanner missed.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recon' })).toBeInTheDocument();
    expect(screen.getByText('network').tagName).toBe('STRONG');
    expect(screen.getByText('1. (25) Which port is open?')).toBeInTheDocument();
    expect(screen.getByText('2. (25) Which host answers?')).toBeInTheDocument();

    const [open, correct] = screen.getAllByRole('textbox') as HTMLInputElement[];
    expect(open).not.toHaveAttribute('readonly');
    expect(correct).toHaveAttribute('readonly');
    await settle(fixture);
    expect(correct.value).toBe('10.0.0.5');
    expect(screen.getByText('Example answer: 443')).toBeVisible();
    expect(screen.getByText('Example answer:')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Submit' })).toBeInTheDocument();
  });

  /**
   * Verifies: during the session the quiz shows the unlock requirements that apply, the attempt counter,
   * the section counter and the score.
   * Interacts with: GamespaceService.getChallengeProgress.
   * Data: a 0.5 weight required on this section, no total requirement; attempt 2 of 3; section 1 of 2; 25 of 100.
   */
  it('shows the unlock requirements, attempts, section count and score during the session', async () => {
    const { container } = await renderQuiz(gameState());

    const note = screen.getByRole('alert');
    expect(note).toHaveTextContent('You score a weight of 0.5 on the current section.');
    expect(within(note).getAllByRole('listitem')).toHaveLength(1);
    expect(container.querySelector('.pop-warning.px-1')).toHaveTextContent('2 of 3');
    expect(screen.getByText('Question Set:').parentElement).toHaveTextContent('Question Set: 1 of 2');
    expect(screen.getByText('Score:').parentElement!.parentElement).toHaveTextContent('Score: 25 of 100');
    expect(screen.queryByText('Final Score:')).not.toBeInTheDocument();
  });

  /**
   * Verifies: Submit (after confirming) grades the section with the answers typed, then reloads the progress
   * for the graded state; a section whose answers are all correct then has no Submit.
   * Interacts with: the answer fields (ngModel), the real ConfirmButtonComponent, GamespaceService.grade/getChallengeProgress.
   * Data: the open question answered "443"; the reload reports both answers correct.
   */
  it('grades a section with the typed answers and reloads the progress', async () => {
    const solved = progress();
    solved.variant.sections[0].questions = [
      question({ text: 'Which port is open?', answer: '443', isCorrect: true, isGraded: true }),
      question({ text: 'Which host answers?', answer: '10.0.0.5', isCorrect: true, isGraded: true }),
    ];
    const getChallengeProgress = vi.fn<(id: string) => Observable<ChallengeProgressView>>()
      .mockReturnValueOnce(of(progress()))
      .mockReturnValueOnce(of(solved));
    const { gamespaceApi, user, fixture } = await renderQuiz(gameState(), { getChallengeProgress });

    await user.type(screen.getAllByRole('textbox')[0], '443');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await settle(fixture);

    expect(gamespaceApi.grade).toHaveBeenCalledExactlyOnceWith({
      sectionIndex: 0,
      questions: [{ answer: '443' }, { answer: '10.0.0.5' }],
      id: 'gs-1',
    });
    expect(gamespaceApi.getChallengeProgress).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument();
    for (const field of screen.getAllByRole('textbox')) {
      expect(field).toHaveAttribute('readonly');
    }
  });

  /**
   * Verifies: a grading error shows the message from the API's error body, and the questions stay.
   * Interacts with: GamespaceService.grade (fails), the real ErrorDivComponent.
   * Data: grade fails with a 400 whose body has a message.
   */
  it('shows the API message when grading fails', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const failure = new HttpErrorResponse({ status: 400, error: { message: 'No attempts remain.' } });
    const { user } = await renderQuiz(gameState(), { grade: vi.fn(() => throwError(() => failure)) });

    await user.click(screen.getByRole('button', { name: 'Submit' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    const errors = screen.getAllByRole('alert').filter(a => a.classList.contains('alert-danger'));
    expect(errors.map(a => a.textContent!.replace(a.querySelector('button')?.textContent ?? '', '').trim()))
      .toEqual(['No attempts remain.']);
    expect(screen.getByText('1. (25) Which port is open?')).toBeInTheDocument();
  });

  /**
   * Verifies: a grading error whose response has no body shows the HTTP error's own message, and the
   * questions stay on screen.
   * Interacts with: GamespaceService.grade (fails), the real ErrorDivComponent.
   * Data: grade fails with a 500 and an empty body.
   */
  it('shows a grading error that has no body', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const failure = new HttpErrorResponse({ status: 500, error: null });
    const { user } = await renderQuiz(gameState(), { grade: vi.fn(() => throwError(() => failure)) });

    await user.click(screen.getByRole('button', { name: 'Submit' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    const errors = screen.getAllByRole('alert').filter(a => a.classList.contains('alert-danger'));
    expect(errors.map(a => a.textContent!.replace(a.querySelector('button')?.textContent ?? '', '').trim()))
      .toEqual(['Http failure response for (unknown url): 500 undefined']);
    expect(screen.getByText('1. (25) Which port is open?')).toBeInTheDocument();
  });

  /**
   * Verifies: after the game is over the quiz shows the final score and attempts used, with no Submit, no
   * unlock note and no running score line.
   * Interacts with: GamespaceService.getChallengeProgress.
   * Data: a gamespace that has ended; progress 50 of 100 after 2 of 3 attempts.
   */
  it('shows the final score and attempts once the game is over', async () => {
    await renderQuiz(gameState({}, 1), { getChallengeProgress: vi.fn(() => of(progress({ score: 50, attempts: 2 }))) });

    expect(screen.getByText('Final Score:').parentElement).toHaveTextContent('Final Score: 50 of 100');
    expect(screen.getByText('Attempts Used:').parentElement).toHaveTextContent('Attempts Used: 2 of 3');
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Score:')).not.toBeInTheDocument();
  });

  /**
   * Verifies: before the session starts the questions show, but there is no Submit, no final score and no
   * running score.
   * Interacts with: GamespaceService.getChallengeProgress.
   * Data: a gamespace whose session starts in an hour.
   */
  it('offers no Submit before the session starts', async () => {
    await renderQuiz(gameState({}, -1));

    expect(screen.getByText('1. (25) Which port is open?')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument();
    expect(screen.queryByText('Final Score:')).not.toBeInTheDocument();
    expect(screen.queryByText('Score:')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a single-section challenge shows no section heading and no section counter.
   * Interacts with: GamespaceService.getChallengeProgress.
   * Data: totalSectionCount 1, a section named "Recon".
   */
  it('titles no section when the challenge has one', async () => {
    const view = progress();
    view.variant.totalSectionCount = 1;
    await renderQuiz(gameState(), { getChallengeProgress: vi.fn(() => of(view)) });

    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByText('Question Set:')).not.toBeInTheDocument();
  });

  /**
   * Verifies: in a multi-section challenge a section without a name is titled by its number.
   * Interacts with: GamespaceService.getChallengeProgress.
   * Data: totalSectionCount 3, an unnamed first section.
   */
  it('titles an unnamed section by its number', async () => {
    const view = progress();
    view.variant.totalSectionCount = 3;
    view.variant.sections[0].name = undefined;
    await renderQuiz(gameState(), { getChallengeProgress: vi.fn(() => of(view)) });

    expect(screen.getByRole('heading', { name: 'Question Set 1' })).toBeInTheDocument();
  });

  /**
   * Verifies: a state with no id requests no progress and renders no questions.
   * Interacts with: GamespaceService.getChallengeProgress.
   * Data: a state with an empty id.
   */
  it('loads nothing for a state without an id', async () => {
    const { gamespaceApi } = await renderQuiz(gameState({ id: '' }));

    expect(gamespaceApi.getChallengeProgress).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
