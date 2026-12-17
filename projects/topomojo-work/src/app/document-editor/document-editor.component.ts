// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { AfterViewInit, Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges } from '@angular/core';
import { Workspace } from '../api/gen/models';
import { BehaviorSubject, interval, merge, Observable, of, Subject, Subscription, timer } from 'rxjs';
import { DocumentService } from '../api/document.service';
import { auditTime, buffer, catchError, debounceTime, filter, map, mergeMap, switchMap, take, tap } from 'rxjs/operators';
import { NgxEditorModel } from 'ngx-monaco-editor-v2';
import { faCloudUploadAlt, faImages, faFileImage, faSpinner, faLock, faInfoCircle } from '@fortawesome/free-solid-svg-icons';
import { NotificationService, HubEvent, Actor } from '../notification.service';
import { CollaborationService, defaultSelection, isEmptyRange, MonacoEditor, Position, Range, Selection,
  Editor, EditorOptions, EditorViewState, EditorChange,
  DocumentChange,  UserTimeMap, RemoteUserData } from '../collaboration.service';

@Component({
    selector: 'app-document-editor',
    templateUrl: './document-editor.component.html',
    styleUrls: ['./document-editor.component.scss'],
    standalone: false
})
export class DocumentEditorComponent implements OnInit, OnChanges, AfterViewInit, OnDestroy {
  @Input() summary!: Workspace;
  docid$ = new Subject<string>();
  dirty$ = new Subject<boolean>();
  save$ = new Subject<boolean>();
  saved$ = new Observable<boolean>();
  editorModel$ = new Observable<NgxEditorModel>();
  doctext = '';
  showPreview = false;
  showImageManager = false;

  faSave = faCloudUploadAlt;
  faImage = faImages;
  faFile = faFileImage;
  faSpinner = faSpinner;
  faLock = faLock;
  faInfoCircle = faInfoCircle;

  readOnly = true; // Initially locked until loaded

  private editor!: Editor;
  editorOptions: EditorOptions = {
    // theme: 'vs-dark',
    minimap: { enabled: false },
    lineNumbers: 'off',
    quickSuggestions: false,
    readOnly: true, // always start readOnly until all loaded
    wordWrap: 'on',
    scrollBeyondLastLine: false,
    linkedEditing: true,
    fixedOverflowWidgets: true
  };
  private editorViewState?: EditorViewState;
  private editorFocused = true;
  private decorations: string[] = [];
  private tooltipMessage?: any;
  private remoteUsers = new Map<string, RemoteUserData>();

  // Collaboration information
  private beginTypingPositions: Array<Position> = [];
  private beginTypingTime?: number;
  private userTimestamps: UserTimeMap = {};
  private timeLastSaved = 0;
  private selections$ = new BehaviorSubject<Selection[]>([
    defaultSelection()
  ]);
  private edits$ = new Subject<DocumentChange>();
  private editorWriteable$ = new Subject<boolean>();
  private editing = false;
  private applyingRemoteEdits = false;
  // The document in the editor, and whether the next one is loading.
  private loadedId?: string;
  private loading = false;
  // The document with a local edit no save has confirmed yet.
  private unsavedId?: string;
  private subs: Subscription[] = [];

  constructor(
    private api: DocumentService,
    private hub: NotificationService,
    private collab: CollaborationService
  ) {

    this.editorModel$ = this.docid$.pipe(
      debounceTime(500),
      filter(id => !!id),
      switchMap(id => this.api.getDocument(id).pipe(
        catchError(err => of('')),
        map(text => ({ id, text }))
        )),
      // A response for a workspace the input has already moved past is dropped: the next load is on its way.
      filter(({ id }) => id === this.summary.id),
      tap(({ id }) => {
        this.resetEditorInfo();
        this.loadedId = id;
        this.loading = false;
      }),
      tap(({ text }) => this.doctext = text),
      map(({ text }) => ({
        value: text,
        language: 'markdown'
      }) as NgxEditorModel)
    );

    this.saved$ = merge(
      this.dirty$.pipe(debounceTime(5000)),
      this.save$
    ).pipe(
      filter(b => !!b && !this.readOnly && !!this.loadedId),
      switchMap(() => {
        const id = this.loadedId!;
        const text = this.doctext;
        return api.updateDocument(id, text).pipe(
          // Still unsaved if it changed while the save was in flight.
          tap(() => { if (this.unsavedId === id && this.doctext === text) { this.unsavedId = undefined; } })
        );
      }),
      mergeMap(() => timer(0, 4000).pipe(
        map(i => !(i % 2)),
        take(2)
      ))
    );

    this.subs.push(

      // remove offline actor cursors
      this.hub.state$.pipe(
        mergeMap(s => s.actors),
        filter(a => !a.online)
      ).subscribe(a =>
        this.updateRemotePositions(a, [])
      ),

      this.hub.documentEvents.subscribe(
        (event: HubEvent) => {

          // console.log(event);

          if (event.action === 'DOCUMENT.CURSOR') {

            this.updateRemotePositions(event.actor, event.model);

          } else if (event.action === 'DOCUMENT.UPDATED') {

            this.applyRemoteEdits(
              this.collab.toDocumentChanges(event.model),
              event.actor.id
            );

            this.editorWriteable$.next(true);

          } else if (event.action === 'DOCUMENT.SAVED') {

            this.tryApplySaved(event.model);

          }
        }
      ),

      this.hub.presenceEvents.subscribe(
        (event: HubEvent) => {
          if (event.action === 'PRESENCE.ARRIVED' || event.action === 'PRESENCE.GREETED') {
            this.emitCursorSelections(this.selections$.value);
          }
        }
      ),

      this.selections$.pipe(
        auditTime(1000), // Not that important, don't send updates as frequently
        map((s) => this.collab.toSelectionsDTO(s))
      ).subscribe(s =>
        this.hub.cursorChanged(s)
      ),

      this.edits$.pipe(
        // tap(c => console.log(c)),
        tap(c => this.startEdit(c.timestamp)),
        tap(c => c.beginTime = this.beginTypingTime || c.timestamp),
        tap(c => this.collab.storeTransformationLog([c], this.hub.me)),
        buffer(interval(500)),
        filter(b => b.length > 0),
        map((edits: DocumentChange[]) => this.collab.toDocumentChangesDTO(edits)),
        tap(() => this.dirty$.next(true)),
        // tap(c => console.log(c)),
        tap(c => this.hub.edited(c)),
        debounceTime(3000),
        tap(() => this.stopEdit())
      ).subscribe(),

      this.editorWriteable$.pipe(
        debounceTime(5000),
        // An unlock queued before a workspace change would open the previous document.
        filter(() => !this.loading)
      ).subscribe(() => {
        this.readOnly = false;
        this.editor.updateOptions({ readOnly: false });
      })
    );

    this.emitCursorSelections();
  }

  ngOnInit(): void {
  }

  ngOnDestroy(): void {
    this.saveUnsaved();
    this.hub.cursorChanged([]);
    this.subs.forEach(s => s.unsubscribe());
  }

  ngAfterViewInit(): void {
    // initial "change" happens before subscription, so fire here after subscribed
    this.docid$.next(this.summary.id);
  }

  ngOnChanges(changes: SimpleChanges): void {
    this.saveUnsaved();
    // The editor still shows the previous document until the next one loads, so lock it now.
    this.loading = true;
    this.readOnly = true;
    this.editor?.updateOptions({ readOnly: true });
    this.docid$.next(changes.summary.currentValue.id);
  }

  // Saves an edit the autosave hasn't sent yet, before another document loads or the editor closes. The editor
  // still holds that document, collaborators' edits included.
  private saveUnsaved(): void {
    if (!this.unsavedId) { return; }
    const id = this.unsavedId;
    this.unsavedId = undefined;
    this.dirty$.next(false);
    this.api.updateDocument(id, this.doctext).subscribe();
  }

  insertImage(text: string): void {
    text = `\n${text}\n\n`;
    const range = this.editor.getSelection() || defaultSelection() // new Selection(1, 1, 1, 1);
    this.editor.executeEdits('image-manager', [{range, text, forceMoveMarkers: true}], );
    this.editor.focus();
  }

  save() : void {
    this.save$.next(true);
    this.dirty$.next(false);
  }

  editorInit(editor: Editor): void {
    this.editor = editor;
    if (this.editorViewState) {
      this.restoreEditorViewState();
    }
    else {
      this.saveEditorViewState();
    }
    editor.getModel()?.setEOL(0); // MonacoEditor.EndOfLineSequence.LF); // must be consistent across browsers
    this.collab.editorEol = this.editor.getModel()?.getEOL() || '\n';
    this.tooltipMessage = this.editor?.getContribution('editor.contrib.messageController');

    editor.onDidChangeCursorPosition((event) => this.editorViewChanged(event.reason) );
    editor.onDidChangeCursorSelection((event) => this.cursorSelectionChanged(event) );
    editor.onDidScrollChange(() => this.editorViewChanged() );
    editor.onDidFocusEditorWidget(() => this.editorFocused = true );
    editor.onDidBlurEditorWidget(() => this.editorFocused = false );
    editor.onDidAttemptReadOnlyEdit(() =>
      this.tooltipMessage?.showMessage(
        'Loading document...',
        this.editor.getPosition()
      )
    );
    editor.onDidChangeModelContent((event: MonacoEditor.IModelContentChangedEvent) => {

      // set local doc text
      this.doctext = this.editor.getValue();

      // Only respond to local edits
      if (event.isFlush || this.applyingRemoteEdits) {
        return;
      }

      this.unsavedId = this.loadedId;

      // this.emitLocalChange(event);
      this.edits$.next({
        changes: event.changes,
        timestamp: Date.now(),
        userTimestamps: {...this.userTimestamps},
        beginPositions: this.beginTypingPositions.length === event.changes.length
          ? [...this.beginTypingPositions]
          : [],
        beginTime: this.beginTypingTime || 0
      } as DocumentChange);

    });

    this.decorations = [];
    this.applyDecorations();

    // make readonly editor writeable
    this.editorWriteable$.next(true);
  }

  private saveEditorViewState(): void {
    this.editorViewState = this.editor?.saveViewState() ?? undefined;
  }

  private restoreEditorViewState(): void {
    if (!this.editorViewState) { return; }
    this.editor.restoreViewState(this.editorViewState);
    if (this.editorFocused) {
      this.editor?.focus();
    }
    this.tooltipMessage = this.editor.getContribution('editor.contrib.messageController');
  }

  private editorViewChanged(reason?: MonacoEditor.CursorChangeReason): void {
    if (reason && reason === 1) { // MonacoEditor.CursorChangeReason.ContentFlush) {
      this.restoreEditorViewState();
    }
    else {
      this.saveEditorViewState();
    }
  }

  private resetEditorInfo(): void {
    this.readOnly = true;
    this.editor?.updateOptions({ readOnly: true });
    this.editorViewState = undefined;
    this.emitCursorSelections();
    this.remoteUsers.clear();
    this.collab.appliedEditsLog = [];
  }

  private tryApplySaved(model: any): void {
    if (model.timestamp <= this.timeLastSaved) { return; }

    this.timeLastSaved = model.timestamp;

    if (this.editing) { return; }

    const diff =
    this.doctext.length !== model.text.length ||
    this.doctext !== model.text;

    if (!diff) { return; }

    this.doctext = model.text;
    this.editor?.setValue(this.doctext);
  }

  private cursorSelectionChanged(event: MonacoEditor.ICursorSelectionChangedEvent): void {

    this.editorViewChanged(event.reason);

    if (event.reason === 1) { //MonacoEditor.CursorChangeReason.ContentFlush) {
      return;
    }

    const selections = [event.selection, ...event.secondarySelections];

    this.emitCursorSelections(selections);

    if (event.reason === 0 && // MonacoEditor.CursorChangeReason.NotSet &&
        event.source === 'keyboard'
     ) {
      return;
    }

    if (this.applyingRemoteEdits) { return; }

    this.storeBeginPositions(selections);
  }

  private emitCursorSelections(selections?: Selection[]): void {
    this.selections$.next(
      selections || [ defaultSelection() ]
    );
  }

  private updateRemotePositions(actor: Actor, selections: any[]): void {

    const user = this.remoteUsers.get(actor.id) || {
      name: actor.name,
      color: actor.color, // this.colors[(this.newColorIndex++) % this.colors.length],
      positions: []
    };

    if (!this.remoteUsers.has(actor.id)) {
      this.remoteUsers.set(actor.id, user);
    }

    // Could apply transformations here, but probably not worth the computation
    user.positions = selections.map((selection) => ({
      range: this.collab.toRange(selection),
      rtl: selection.r ?? false
    }));

    this.applyDecorations();
  }

  private applyDecorations(): void {
    if (!this.editor) { return; }

    const newDecorations: any[] = [];
    this.remoteUsers.forEach((user, info) => {
      user.positions.forEach(cursor => {
        const range = cursor.range;
        const isSelection = !isEmptyRange(cursor.range);
        // const cursorPosition = cursor.rtl ? range.getStartPosition() : range.getEndPosition();
        // const cursorRange = Range.fromPositions(cursorPosition, cursorPosition);
        const cursorPosition = cursor.rtl
          ? { lineNumber: range.startLineNumber, column: range.startColumn } as Position
          : { lineNumber: range.endLineNumber, column: range.endColumn } as Position
        ;
        const cursorRange = {
          startLineNumber: cursorPosition.lineNumber,
          startColumn: cursorPosition.column,
          endLineNumber: cursorPosition.lineNumber,
          endColumn: cursorPosition.column
        } as Range;
        const cursorBetween = cursorPosition.column === 1 ? '' : 'editor-cursor-between';
        const decor = { isWholeLine: false, stickiness: 1 };
        if (isSelection) { // Selection decoration
          newDecorations.push({
            range,
            options: { ...decor, className: `bg-${user.color} editor-selection` }
          });
        }
        newDecorations.push({ // Cursor decoration
          range: cursorRange,
          options: { ...decor,
            className: `bg-${user.color} editor-cursor ${cursorBetween}`,
            hoverMessage: { value: user.name }
          }
        });
        newDecorations.push({ // Cursor top box decoration
          range: cursorRange,
          options: { ...decor, className: `bg-${user.color} editor-top` }
        });
      });
    });

    this.decorations = this.editor?.deltaDecorations(this.decorations, newDecorations) || [];
  }

  private storeBeginPositions(selections?: Selection[]): void {

    this.beginTypingPositions = selections?.map(s => s.getStartPosition())
      .sort((a, b) =>  -this.comparePosition(a, b) ) ?? [];

  }

  private comparePosition(a: Position, b: Position) : number {
    return a.lineNumber !== b.lineNumber ? a.lineNumber - b.lineNumber : a.column - b.column;
  }

  private startEdit(timestamp: number): void {
    // this.contentChanged();
    this.editing = true;
    if (!this.beginTypingTime) {
      this.beginTypingTime = timestamp;
    }
  }

  private stopEdit(): void {
    this.editing = false;
    this.beginTypingTime = undefined;
    this.storeBeginPositions(this.selections$.value);
    // this.storeBeginPositions(this.editor?.getSelections() ?? undefined);
    this.emitCursorSelections(this.selections$.value);
  }

  private applyRemoteEdits(changeModel: DocumentChange[], uid: string): void {

    this.applyingRemoteEdits = true;

    const tracker = {start: 0, set: false};

    let latestTimestamp = 0;
    const applied: DocumentChange[] = [];

    // A batch that fails to apply must not leave the flag set (local edits would stop
    // being sent and saved) or drop the batches already applied from the log.
    try {
      changeModel.forEach((dc: DocumentChange) => {
        dc.changes = this.collab.applyTransformations(dc, uid, tracker);
        const position = this.editor.getPosition();
        const shouldPreserveCursor = this.shouldPreserveCursor(dc.changes, position);

        // TODO: can use returned undo operations to store/modify so undo stack works with remote editors
        this.editor?.getModel()?.applyEdits(dc.changes);

        if (position && shouldPreserveCursor) {
          this.editor?.setPosition(position);
        }

        applied.push(dc);
        latestTimestamp = dc.timestamp;
      });
    } catch (e) {
      console.error('Could not apply remote edits', e);
    } finally {
      this.collab.storeTransformationLog(applied, uid);
      if (applied.length) {
        this.userTimestamps[uid.substr(0, 8)] = latestTimestamp;
      }
      this.applyingRemoteEdits = false;
    }
    // console.log(this.userTimestamps);
  }

  /* For simple edits and selections, don't let remote users move cursor when at same position */
  private shouldPreserveCursor(changes: EditorChange[], position: Position | null): boolean | null {
    const selections = this.editor?.getSelections() ?? [];
    return (changes.length === 1 && selections.length === 1 && position &&
      selections[0].startLineNumber === selections[0].endLineNumber &&
      selections[0].startColumn === selections[0].endColumn &&
      changes[0].range.startLineNumber === position.lineNumber &&
      changes[0].range.startColumn === position.column);
  }

}
