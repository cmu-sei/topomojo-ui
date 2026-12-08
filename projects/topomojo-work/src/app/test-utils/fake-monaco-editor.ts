// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

// Monaco cannot load in jsdom (ngx-monaco-editor-v2 fetches an AMD loader from
// assets/monaco at runtime), so specs declare FakeMonacoEditorComponent in
// place of MonacoEditorModule. It has the real EditorComponent's selector,
// inputs (`options`, `model`, `insideNg`), output (`onInit`) and value
// accessor, so the parents' `[(ngModel)]` / `formControlName` bindings and
// their `editorInit($event)` handlers still run. `onInit` hands the parent a
// FakeMonacoEditor: the editor members the parents call, typed off
// monaco-editor's IStandaloneCodeEditor, backed by a plain-text model, with
// recorders for what the parent did and drivers for what a user or Monaco
// would do (type, select, focus, blur, a read-only edit attempt).

import { AfterViewInit, Component, EventEmitter, forwardRef, Input, OnDestroy, Output } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import type { editor, IDisposable, IEvent, IPosition, IRange, Position, Selection } from 'monaco-editor';
import type { NgxEditorModel } from 'ngx-monaco-editor-v2';

type CodeEditor = editor.IStandaloneCodeEditor;
type ScrollEvent = Parameters<Parameters<CodeEditor['onDidScrollChange']>[0]>[0];
type EditorOptionsUpdate = Parameters<CodeEditor['updateOptions']>[0];

/** The editor members the app's parents (document, challenge, variant editors) call. */
type EditorMembers =
  | 'updateOptions'
  | 'getValue'
  | 'setValue'
  | 'getPosition'
  | 'setPosition'
  | 'getSelection'
  | 'getSelections'
  | 'executeEdits'
  | 'focus'
  | 'deltaDecorations'
  | 'saveViewState'
  | 'restoreViewState'
  | 'getContribution'
  | 'onDidChangeModelContent'
  | 'onDidChangeCursorPosition'
  | 'onDidChangeCursorSelection'
  | 'onDidScrollChange'
  | 'onDidFocusEditorWidget'
  | 'onDidBlurEditorWidget'
  | 'onDidAttemptReadOnlyEdit'
  | 'layout'
  | 'dispose';

/** The text-model members the parents call through `editor.getModel()`. */
type ModelMembers = 'getValue' | 'setValue' | 'getEOL' | 'setEOL' | 'applyEdits';

/** CursorChangeReason values (an ambient enum in monaco-editor's types). */
export const CursorChangeReason = {
  NotSet: 0 as editor.CursorChangeReason,
  ContentFlush: 1 as editor.CursorChangeReason,
  Explicit: 3 as editor.CursorChangeReason,
};

class Emitter<T> {
  private listeners: ((e: T) => unknown)[] = [];

  readonly event: IEvent<T> = (listener) => {
    this.listeners.push(listener);
    return { dispose: () => (this.listeners = this.listeners.filter((l) => l !== listener)) } satisfies IDisposable;
  };

  fire(e: T): void {
    [...this.listeners].forEach((l) => l(e));
  }

  get count(): number {
    return this.listeners.length;
  }
}

/** A Monaco Selection as a plain object with the methods the app calls on one. */
export function fakeSelection(range: IRange, direction: 'ltr' | 'rtl' = 'ltr'): Selection {
  const start = { lineNumber: range.startLineNumber, column: range.startColumn };
  const end = { lineNumber: range.endLineNumber, column: range.endColumn };
  const head = direction === 'rtl' ? start : end;
  const anchor = direction === 'rtl' ? end : start;
  return {
    ...range,
    selectionStartLineNumber: anchor.lineNumber,
    selectionStartColumn: anchor.column,
    positionLineNumber: head.lineNumber,
    positionColumn: head.column,
    getDirection: () => (direction === 'rtl' ? 1 : 0),
    getStartPosition: () => start,
    getEndPosition: () => end,
    getPosition: () => head,
  } as unknown as Selection;
}

/** A Monaco Position as a plain object. */
export function fakePosition(lineNumber: number, column: number): Position {
  return { lineNumber, column } as Position;
}

/** A plain-text model: applies edits by line and column, like Monaco's. */
export class FakeTextModel implements Pick<editor.ITextModel, ModelMembers> {
  /** Every EndOfLineSequence the parent set. */
  readonly eolSets: editor.EndOfLineSequence[] = [];
  private text: string;

  constructor(
    value: string,
    private readonly changed: (e: editor.IModelContentChangedEvent) => void,
  ) {
    this.text = value;
  }

  getValue(): string {
    return this.text;
  }

  /** Replaces the whole text, firing a flush change (as Monaco does). */
  setValue(newValue: string | editor.ITextSnapshot): void {
    const value = typeof newValue === 'string' ? newValue : '';
    const range = this.fullRange();
    this.text = value;
    this.changed(this.event([{ range, text: value }], true));
  }

  getEOL(): string {
    return '\n';
  }

  setEOL(eol: editor.EndOfLineSequence): void {
    this.eolSets.push(eol);
  }

  /** Applies the edits against the current text and fires one content change. */
  applyEdits(operations: readonly editor.IIdentifiedSingleEditOperation[], _computeUndoEdits?: boolean): editor.IValidEditOperation[] {
    this.replace(operations);
    return [];
  }

  /** Applies edits without the Monaco change event (the editor fires it). */
  replace(operations: readonly editor.ISingleEditOperation[]): void {
    const ordered = [...operations].sort((a, b) => this.offsetOf(startOf(b.range)) - this.offsetOf(startOf(a.range)));
    for (const op of ordered) {
      const from = this.offsetOf(startOf(op.range));
      const to = this.offsetOf(endOf(op.range));
      this.text = this.text.slice(0, from) + (op.text ?? '') + this.text.slice(to);
    }
    this.changed(this.event(operations.map((o) => ({ range: o.range, text: o.text ?? '' })), false));
  }

  private event(changes: { range: IRange; text: string }[], isFlush: boolean): editor.IModelContentChangedEvent {
    return {
      changes: changes.map((c) => ({ range: c.range, rangeOffset: this.offsetOf(startOf(c.range)), rangeLength: 0, text: c.text })),
      eol: '\n',
      versionId: 0,
      isUndoing: false,
      isRedoing: false,
      isFlush,
      isEolChange: false,
      detailedReasonsChangeLengths: [],
    };
  }

  private fullRange(): IRange {
    const lines = this.text.split('\n');
    return { startLineNumber: 1, startColumn: 1, endLineNumber: lines.length, endColumn: lines[lines.length - 1].length + 1 };
  }

  private offsetOf(p: IPosition): number {
    const lines = this.text.split('\n');
    let offset = 0;
    for (let i = 0; i < p.lineNumber - 1 && i < lines.length; i++) {
      offset += lines[i].length + 1;
    }
    return Math.min(offset + p.column - 1, this.text.length);
  }
}

function startOf(r: IRange): IPosition {
  return { lineNumber: r.startLineNumber, column: r.startColumn };
}

function endOf(r: IRange): IPosition {
  return { lineNumber: r.endLineNumber, column: r.endColumn };
}

/**
 * The editor object `onInit` emits. `getModel()` returns the FakeTextModel
 * (the subset of ITextModel the parents call); everything else is typed off
 * IStandaloneCodeEditor.
 */
export class FakeMonacoEditor implements Pick<CodeEditor, EditorMembers> {
  /** Every `updateOptions` call, in order. */
  readonly optionUpdates: EditorOptionsUpdate[] = [];
  /** Every `executeEdits` call, in order. */
  readonly executedEdits: { source: string | null | undefined; edits: editor.IIdentifiedSingleEditOperation[] }[] = [];
  /** The decorations currently applied (the last `deltaDecorations` set). */
  decorations: editor.IModelDeltaDecoration[] = [];
  /** Every `restoreViewState` call. */
  readonly restoredViewStates: (editor.ICodeEditorViewState | null)[] = [];
  /** Messages shown through the editor's message controller (`showMessage`). */
  readonly messages: { message: string; position: IPosition | null }[] = [];
  focusCount = 0;
  disposed = false;
  /** The merged options: the construction options plus every update. */
  readonly options: editor.IStandaloneEditorConstructionOptions;

  private readonly content = new Emitter<editor.IModelContentChangedEvent>();
  private readonly cursorPosition = new Emitter<editor.ICursorPositionChangedEvent>();
  private readonly cursorSelection = new Emitter<editor.ICursorSelectionChangedEvent>();
  private readonly scroll = new Emitter<ScrollEvent>();
  private readonly focusWidget = new Emitter<void>();
  private readonly blurWidget = new Emitter<void>();
  private readonly readOnlyEdit = new Emitter<void>();
  private readonly model: FakeTextModel;
  private selections: Selection[] = [fakeSelection({ startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 })];
  private decorationIds = 0;
  private readonly messageController = {
    dispose: () => {},
    showMessage: (message: string, position: IPosition | null) => this.messages.push({ message, position }),
  };

  readonly onDidChangeModelContent = this.content.event;
  readonly onDidChangeCursorPosition = this.cursorPosition.event;
  readonly onDidChangeCursorSelection = this.cursorSelection.event;
  readonly onDidScrollChange = this.scroll.event;
  readonly onDidFocusEditorWidget = this.focusWidget.event;
  readonly onDidBlurEditorWidget = this.blurWidget.event;
  readonly onDidAttemptReadOnlyEdit = this.readOnlyEdit.event;

  constructor(value: string, options: editor.IStandaloneEditorConstructionOptions = {}) {
    this.options = { ...options };
    this.model = new FakeTextModel(value, (e) => this.content.fire(e));
  }

  // ----- IStandaloneCodeEditor members the parents call -----

  updateOptions(newOptions: EditorOptionsUpdate): void {
    this.optionUpdates.push(newOptions);
    Object.assign(this.options, newOptions);
  }

  getModel(): FakeTextModel {
    return this.model;
  }

  getValue(): string {
    return this.model.getValue();
  }

  setValue(newValue: string): void {
    this.model.setValue(newValue);
    this.setSelectionsFrom([{ startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }], 'model', CursorChangeReason.ContentFlush);
  }

  getPosition(): Position | null {
    const s = this.selections[0];
    return fakePosition(s.positionLineNumber, s.positionColumn);
  }

  setPosition(position: IPosition, source = 'api'): void {
    this.setSelectionsFrom(
      [{ startLineNumber: position.lineNumber, startColumn: position.column, endLineNumber: position.lineNumber, endColumn: position.column }],
      source,
      CursorChangeReason.Explicit,
    );
  }

  getSelection(): Selection | null {
    return this.selections[0] ?? null;
  }

  getSelections(): Selection[] | null {
    return [...this.selections];
  }

  executeEdits(source: string | null | undefined, edits: editor.IIdentifiedSingleEditOperation[]): boolean {
    this.executedEdits.push({ source, edits });
    this.model.replace(edits);
    return true;
  }

  focus(): void {
    this.focusCount++;
  }

  deltaDecorations(oldDecorations: string[], newDecorations: editor.IModelDeltaDecoration[]): string[] {
    this.decorations = [...newDecorations];
    return newDecorations.map(() => `decoration-${++this.decorationIds}`);
  }

  /** The cursor state only (the fake has no scrolling or folding). */
  saveViewState(): editor.ICodeEditorViewState | null {
    return {
      cursorState: this.selections.map((s) => ({
        inSelectionMode: s.startLineNumber !== s.endLineNumber || s.startColumn !== s.endColumn,
        selectionStart: { lineNumber: s.selectionStartLineNumber, column: s.selectionStartColumn },
        position: { lineNumber: s.positionLineNumber, column: s.positionColumn },
      })),
      viewState: { scrollLeft: 0, firstPosition: { lineNumber: 1, column: 1 }, firstPositionDeltaTop: 0 },
      contributionsState: {},
    };
  }

  /** Puts the cursors back, firing the cursor events Monaco fires (source 'restoreState'). */
  restoreViewState(state: editor.ICodeEditorViewState | null): void {
    this.restoredViewStates.push(state);
    if (!state?.cursorState.length) {
      return;
    }
    const ranges = state.cursorState.map((c) => {
      const [a, b] = [c.selectionStart, c.position].sort((x, y) => x.lineNumber - y.lineNumber || x.column - y.column);
      return { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column };
    });
    this.setSelectionsFrom(ranges, 'restoreState', CursorChangeReason.NotSet);
  }

  getContribution<T extends editor.IEditorContribution>(id: string): T | null {
    return id === 'editor.contrib.messageController' ? (this.messageController as unknown as T) : null;
  }

  layout(): void {}

  dispose(): void {
    this.disposed = true;
  }

  // ----- Drivers: what the user or Monaco does -----

  /**
   * Types `text` over the current selection (an insert at the cursor), as a
   * keystroke does: one non-flush content change, then the cursor moves after
   * the text (selection change from 'keyboard', reason NotSet).
   */
  type(text: string): void {
    const s = this.selections[0];
    const range = { startLineNumber: s.startLineNumber, startColumn: s.startColumn, endLineNumber: s.endLineNumber, endColumn: s.endColumn };
    this.model.replace([{ range, text }]);
    const lines = text.split('\n');
    const line = range.startLineNumber + lines.length - 1;
    const column = lines.length > 1 ? lines[lines.length - 1].length + 1 : range.startColumn + text.length;
    this.setSelectionsFrom([{ startLineNumber: line, startColumn: column, endLineNumber: line, endColumn: column }], 'keyboard', CursorChangeReason.NotSet);
  }

  /** Moves the cursor or selection, as a click or arrow key does (reason Explicit). */
  select(ranges: IRange[], source = 'mouse', reason = CursorChangeReason.Explicit, direction: 'ltr' | 'rtl' = 'ltr'): void {
    this.setSelectionsFrom(ranges, source, reason, direction);
  }

  scrollTo(scrollTop: number): void {
    this.scroll.fire({ scrollTop } as ScrollEvent);
  }

  focusEditorWidget(): void {
    this.focusWidget.fire();
  }

  blurEditorWidget(): void {
    this.blurWidget.fire();
  }

  /** What Monaco fires when the user types into a read-only editor. */
  attemptReadOnlyEdit(): void {
    this.readOnlyEdit.fire();
  }

  /** How many listeners the parent registered on content changes. */
  get contentListenerCount(): number {
    return this.content.count;
  }

  private setSelectionsFrom(ranges: IRange[], source: string, reason: editor.CursorChangeReason, direction: 'ltr' | 'rtl' = 'ltr'): void {
    const old = this.selections;
    this.selections = ranges.map((r) => fakeSelection(r, direction));
    const [selection, ...secondarySelections] = this.selections;
    const position = fakePosition(selection.positionLineNumber, selection.positionColumn);
    this.cursorPosition.fire({
      position,
      secondaryPositions: secondarySelections.map((s) => fakePosition(s.positionLineNumber, s.positionColumn)),
      reason,
      source,
    });
    this.cursorSelection.fire({
      selection,
      secondarySelections,
      modelVersionId: 0,
      oldSelections: old,
      oldModelVersionId: 0,
      source,
      reason,
    });
  }
}

/**
 * Stands in for ngx-monaco-editor-v2's EditorComponent. Like the real one, it
 * creates its editor after the view initializes and emits it from `onInit` a
 * microtask later (the real one waits for the Monaco loader), creates a new
 * editor and emits again when `model` or `options` changes afterwards, starts
 * from `model.value` when a model is bound and from the written form value
 * otherwise, and reports every content change to the form.
 */
@Component({
  selector: 'ngx-monaco-editor',
  template: '',
  standalone: false,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => FakeMonacoEditorComponent), multi: true }],
})
export class FakeMonacoEditorComponent implements AfterViewInit, OnDestroy, ControlValueAccessor {
  @Input() insideNg = false;
  @Output() onInit = new EventEmitter<FakeMonacoEditor>();

  /** The editor the parent currently holds. */
  editor?: FakeMonacoEditor;
  /** Every editor created, oldest first. */
  readonly editors: FakeMonacoEditor[] = [];
  /** The form value last written by the parent. */
  value = '';
  disabled = false;

  private _options: editor.IStandaloneEditorConstructionOptions = {};
  private _model?: NgxEditorModel;
  private viewReady = false;
  private propagateChange: (value: string) => void = () => {};
  private onTouched: () => void = () => {};

  @Input()
  set options(options: editor.IStandaloneEditorConstructionOptions) {
    this._options = { ...options };
    this.recreate();
  }
  get options(): editor.IStandaloneEditorConstructionOptions {
    return this._options;
  }

  @Input()
  set model(model: NgxEditorModel) {
    this._model = model;
    this.recreate();
  }
  get model(): NgxEditorModel | undefined {
    return this._model;
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.create();
  }

  ngOnDestroy(): void {
    this.editor?.dispose();
    this.editor = undefined;
  }

  /** Like the real one, sets an existing editor's text in a `setTimeout` (after the form has registered its listener). */
  writeValue(value: string | null): void {
    this.value = value || '';
    setTimeout(() => {
      if (this.editor && !this._model) {
        this.editor.setValue(this.value);
      }
    });
  }

  registerOnChange(fn: (value: string) => void): void {
    this.propagateChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled = disabled;
    this._options = { ...this._options, readOnly: disabled || this._options.readOnly };
  }

  private recreate(): void {
    if (this.editor) {
      this.editor.dispose();
      this.create();
    }
  }

  private create(): void {
    if (!this.viewReady) {
      return;
    }
    const created = new FakeMonacoEditor(this._model ? this._model.value : this.value, this._options);
    created.onDidChangeModelContent(() => {
      this.value = created.getValue();
      this.propagateChange(this.value);
    });
    created.onDidBlurEditorWidget(() => this.onTouched());
    this.editor = created;
    this.editors.push(created);
    Promise.resolve().then(() => {
      if (this.editor === created) {
        this.onInit.emit(created);
      }
    });
  }
}
