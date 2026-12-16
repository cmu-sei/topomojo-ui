// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { BehaviorSubject, NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { MarkdownModule, MARKED_OPTIONS } from 'ngx-markdown';
import { marked } from 'marked';
import { DocumentService } from '../api/document.service';
import { Workspace } from '../api/gen/models';
import { DocumentChangeDTO } from '../collaboration.service';
import { markedOptionsFactory } from '../config.service';
import { HubEvent, HubState, NotificationService } from '../notification.service';
import { ApiStub } from '../test-utils/api-stub';
import { FakeMonacoEditor, FakeMonacoEditorComponent } from '../test-utils/fake-monaco-editor';
import { renderComponent } from '../test-utils/render-component';
import { DocumentEditorComponent } from './document-editor.component';

@Component({ selector: 'app-image-manager', template: '', standalone: false })
class ImageManagerStub {
  @Input() guid = '';
  @Output() added = new EventEmitter<string>();
}

const SAVE = 'Save your document changes.';
const READ_ONLY = 'Read-only: you do not have permission to edit this document.';
const PREVIEW = 'Toggle preview mode to see how the document will look to players.';
const IMAGES = 'Upload and insert images into your Markdown document.';

function workspace(id: string, name = 'Lab'): Workspace {
  return {
    id, name, description: '', tags: '', author: '', audience: '', templateScope: '',
    stats: { id, activeGamespaceCount: 0, launchCount: 0, lastActivity: '' },
  };
}

const WS = workspace('ws-1111-aaaa');
const OTHER = { id: 'bbbbbbbb-2222', name: 'Other Author', color: 'info', online: true };

describe('DocumentEditorComponent', () => {
  beforeEach(() => {
    // The editor's streams run on rxjs's async scheduler (debounce, audit,
    // buffer(interval(500)), timer): setInterval plus Date.now for the
    // debounce bookkeeping. setTimeout stays real for Testing Library.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    // markedOptionsFactory and ngx-markdown both call marked.use() on the shared marked instance.
    marked.setOptions(marked.getDefaults());
  });

  function hubStub() {
    return {
      state$: new BehaviorSubject<HubState>({ id: WS.id, initialized: true, connected: true, joined: true, actors: [] }),
      documentEvents: new Subject<HubEvent>(),
      presenceEvents: new Subject<HubEvent>(),
      cursorChanged: vi.fn(),
      edited: vi.fn(),
      me: 'aaaaaaaa-1111',
    } satisfies Pick<NotificationService, 'state$' | 'documentEvents' | 'presenceEvents' | 'cursorChanged' | 'edited' | 'me'>;
  }

  async function renderEditor(options: { docs?: Record<string, string>; getDocument?: (id: string) => Observable<string> } = {}) {
    const docs = options.docs ?? { [WS.id]: '# Lab\n\nStart here.' };
    const hub = hubStub();
    const documentApi = {
      getDocument: options.getDocument ?? vi.fn((id: string) => of(docs[id] ?? '')),
      updateDocument: vi.fn((_id: string, _text: string) => of(null)),
    } satisfies ApiStub<DocumentService>;
    const user = userEvent.setup();
    const result = await renderComponent(DocumentEditorComponent, {
      declarations: [FakeMonacoEditorComponent, ImageManagerStub],
      imports: [
        FontAwesomeModule, ButtonsModule, TooltipModule,
        // The app's markdown configuration (app.module.ts): the real renderer and Angular's real sanitizer.
        MarkdownModule.forRoot({ markedOptions: { provide: MARKED_OPTIONS, useFactory: markedOptionsFactory } }),
      ],
      componentInputs: { summary: WS },
      providers: [
        { provide: NotificationService, useValue: hub },
        { provide: DocumentService, useValue: documentApi },
      ],
    });
    return { ...result, hub, documentApi, user };
  }

  /** Lets the 500 ms document debounce run, renders the editor and lets it emit onInit. */
  async function loadDocument(fixture: ComponentFixture<DocumentEditorComponent>): Promise<FakeMonacoEditor> {
    await vi.advanceTimersByTimeAsync(500);
    fixture.detectChanges();
    await fixture.whenStable();
    return monacoHost(fixture).editor!;
  }

  function monacoHost(fixture: ComponentFixture<DocumentEditorComponent>): FakeMonacoEditorComponent {
    return fixture.debugElement.query(By.directive(FakeMonacoEditorComponent)).componentInstance;
  }

  /** Waits out the 5 s read-only lock after the editor initializes. */
  async function unlock(fixture: ComponentFixture<DocumentEditorComponent>): Promise<void> {
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
  }

  function remoteEdit(dto: DocumentChangeDTO[], actor = OTHER): HubEvent {
    return { action: 'DOCUMENT.UPDATED', actor, model: dto };
  }

  /**
   * Verifies: the component mounts with the stubs its constructor needs.
   * Interacts with: getDefaultProviders, NotificationService and DocumentService stubs.
   * Data: one workspace summary.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderEditor();

    expect(fixture.componentInstance).toBeInstanceOf(DocumentEditorComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the workspace document is fetched once after the debounce and handed to the editor as a markdown model.
   * Interacts with: DocumentService.getDocument, FakeMonacoEditorComponent (model input, onInit).
   * Data: workspace ws-1111-aaaa whose document is "# Lab\n\nStart here.".
   */
  it('loads the workspace document into a markdown editor model', async () => {
    const { fixture, documentApi } = await renderEditor();
    expect(screen.queryByText('Document')).not.toBeInTheDocument();

    const editor = await loadDocument(fixture);

    expect(documentApi.getDocument).toHaveBeenCalledTimes(1);
    expect(documentApi.getDocument).toHaveBeenCalledWith(WS.id);
    expect(monacoHost(fixture).model).toEqual({ value: '# Lab\n\nStart here.', language: 'markdown' });
    expect(editor.getValue()).toBe('# Lab\n\nStart here.');
    expect(screen.getByText('Document')).toBeInTheDocument();
  });

  /**
   * Verifies: the editor is created with the component's options (read-only, no minimap, word wrap) and set to LF line endings.
   * Interacts with: FakeMonacoEditorComponent (options input), FakeMonacoEditor (getModel().setEOL).
   * Data: the default document.
   */
  it('creates the editor read-only with LF line endings', async () => {
    const { fixture } = await renderEditor();

    const editor = await loadDocument(fixture);

    expect(monacoHost(fixture).options).toEqual(expect.objectContaining({
      readOnly: true, minimap: { enabled: false }, lineNumbers: 'off', wordWrap: 'on', quickSuggestions: false,
    }));
    expect(editor.getModel().eolSets).toEqual([0]);
  });

  /**
   * Verifies: a failed document request leaves an empty editor rather than no editor.
   * Interacts with: DocumentService.getDocument (errors).
   * Data: getDocument fails with a 404.
   */
  it('opens an empty document when the request fails', async () => {
    const { fixture } = await renderEditor({ getDocument: vi.fn(() => throwError(() => new Error('404'))) });

    const editor = await loadDocument(fixture);

    expect(editor.getValue()).toBe('');
  });

  describe('read-only and writable states', () => {
    /**
     * Verifies: until the editor has been initialized for 5 s the lock icon shows and the Save button is hidden.
     * Interacts with: FakeMonacoEditor (no updateOptions yet).
     * Data: the default document, 4.9 s after the editor initialized.
     */
    it('shows the read-only lock and hides Save while the document is loading', async () => {
      const { fixture } = await renderEditor();
      const editor = await loadDocument(fixture);

      await vi.advanceTimersByTimeAsync(4900);
      fixture.detectChanges();

      expect(screen.getByLabelText(READ_ONLY)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: SAVE })).not.toBeInTheDocument();
      expect(editor.optionUpdates).toEqual([]);
    });

    /**
     * Verifies: 5 s after the editor initializes it becomes writable: the lock goes, Save shows, and the editor is told readOnly false.
     * Interacts with: FakeMonacoEditor.updateOptions.
     * Data: the default document, 5 s after the editor initialized.
     */
    it('unlocks the editor and shows Save once the document has loaded', async () => {
      const { fixture } = await renderEditor();
      const editor = await loadDocument(fixture);

      await unlock(fixture);

      expect(screen.queryByLabelText(READ_ONLY)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: SAVE })).toBeVisible();
      expect(editor.optionUpdates).toEqual([{ readOnly: false }]);
    });

    /**
     * Verifies: typing into the locked editor shows Monaco's "Loading document..." message at the cursor.
     * Interacts with: FakeMonacoEditor (onDidAttemptReadOnlyEdit, message controller).
     * Data: the editor before it unlocks, cursor at 1:1.
     */
    it('tells the user the document is loading when they type while it is locked', async () => {
      const { fixture } = await renderEditor();
      const editor = await loadDocument(fixture);

      editor.attemptReadOnlyEdit();

      expect(editor.messages).toEqual([{ message: 'Loading document...', position: { lineNumber: 1, column: 1 } }]);
    });

    /**
     * Verifies: switching to another workspace locks the editor again, loads that workspace's document, and unlocks it 5 s later.
     * Interacts with: DocumentService.getDocument, FakeMonacoEditor (updateOptions on the old editor, a new editor for the new model).
     * Data: workspaces ws-1111-aaaa and ws-2222-bbbb with different documents.
     */
    it('locks the editor again while another workspace document loads', async () => {
      const second = workspace('ws-2222-bbbb', 'Second');
      const { fixture, documentApi } = await renderEditor({ docs: { [WS.id]: 'first', [second.id]: 'second' } });
      const first = await loadDocument(fixture);
      await unlock(fixture);

      fixture.componentRef.setInput('summary', second);
      fixture.detectChanges();
      const next = await loadDocument(fixture);

      expect(documentApi.getDocument).toHaveBeenLastCalledWith(second.id);
      // Locked when the workspace changes, and again when its document loads.
      expect(first.optionUpdates).toEqual([{ readOnly: false }, { readOnly: true }, { readOnly: true }]);
      expect(next).not.toBe(first);
      expect(next.getValue()).toBe('second');
      expect(screen.getByLabelText(READ_ONLY)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: SAVE })).not.toBeInTheDocument();

      await unlock(fixture);
      expect(next.optionUpdates).toEqual([{ readOnly: false }]);
      expect(screen.getByRole('button', { name: SAVE })).toBeVisible();
    });
  });

  describe('saving', () => {
    /**
     * Verifies: Save sends the current editor text and shows the Saved icon for 4 s.
     * Interacts with: DocumentService.updateDocument, FakeMonacoEditor.type.
     * Data: the unlocked default document with "Intro " typed at 1:1.
     */
    it('saves the edited text from the Save button and shows Saved briefly', async () => {
      const { fixture, documentApi, user } = await renderEditor();
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      editor.type('Intro ');

      const save = screen.getByRole('button', { name: SAVE });
      await user.click(save);
      // Closes the hover tooltip, whose positioning runs every animation frame while it is open.
      await user.unhover(save);

      expect(documentApi.updateDocument).toHaveBeenCalledTimes(1);
      expect(documentApi.updateDocument).toHaveBeenCalledWith(WS.id, 'Intro # Lab\n\nStart here.');
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      expect(screen.getByLabelText('Saved')).toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(4000);
      fixture.detectChanges();
      expect(screen.queryByLabelText('Saved')).not.toBeInTheDocument();
    });

    /**
     * Verifies: an edit is saved automatically after 5 s without further edits.
     * Interacts with: DocumentService.updateDocument, FakeMonacoEditor.type.
     * Data: the unlocked default document with "!" typed at 1:1.
     */
    it('saves automatically 5 s after the last edit', async () => {
      const { fixture, documentApi } = await renderEditor();
      const editor = await loadDocument(fixture);
      await unlock(fixture);

      editor.type('!');
      await vi.advanceTimersByTimeAsync(5000);
      expect(documentApi.updateDocument).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(500);

      expect(documentApi.updateDocument).toHaveBeenCalledTimes(1);
      expect(documentApi.updateDocument).toHaveBeenCalledWith(WS.id, '!# Lab\n\nStart here.');
    });

    /**
     * Verifies: an edit not yet autosaved when another workspace starts loading is saved at once to the document it
     * was typed in, and not again to either workspace.
     * Interacts with: DocumentService (getDocument, updateDocument), FakeMonacoEditor.type.
     * Data: "!" typed into the unlocked first document, then a second workspace set 1 s later; 10 s pass.
     */
    it('saves an unsaved edit to its document when another workspace loads', async () => {
      const second = workspace('ws-2222-bbbb', 'Second');
      const { fixture, documentApi } = await renderEditor({ docs: { [WS.id]: 'first', [second.id]: 'second' } });
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      editor.type('!');
      await vi.advanceTimersByTimeAsync(1000);

      fixture.componentRef.setInput('summary', second);
      fixture.detectChanges();
      expect(documentApi.updateDocument).toHaveBeenCalledExactlyOnceWith(WS.id, '!first');
      await vi.advanceTimersByTimeAsync(10000);

      expect(documentApi.updateDocument).toHaveBeenCalledOnce();
    });

    /**
     * Verifies: the editor locks as soon as another workspace is set, before its document loads, so nothing typed
     * into the previous document in the meantime counts against the next one.
     * Interacts with: FakeMonacoEditor (optionUpdates), the summary input.
     * Data: the unlocked first document, then a second workspace set.
     */
    it('locks the editor as soon as another workspace is set', async () => {
      const second = workspace('ws-2222-bbbb', 'Second');
      const { fixture } = await renderEditor({ docs: { [WS.id]: 'first', [second.id]: 'second' } });
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      expect(fixture.componentInstance.readOnly).toBe(false);

      fixture.componentRef.setInput('summary', second);
      fixture.detectChanges();

      expect(fixture.componentInstance.readOnly).toBe(true);
      expect(editor.optionUpdates.at(-1)).toEqual({ readOnly: true });
    });

    /**
     * Verifies: the pending save sends the editor's text when another workspace is set, a collaborator's edit made
     * after the last local keystroke included.
     * Interacts with: DocumentService.updateDocument, NotificationService.documentEvents (DOCUMENT.UPDATED),
     * FakeMonacoEditor.type.
     * Data: "!" typed into "first", then a collaborator inserts "R" at 1:1, then a second workspace set.
     */
    it('saves collaborators\' edits with a pending edit when another workspace loads', async () => {
      const second = workspace('ws-2222-bbbb', 'Second');
      const { fixture, documentApi, hub } = await renderEditor({ docs: { [WS.id]: 'first', [second.id]: 'second' } });
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      editor.type('!');
      await vi.advanceTimersByTimeAsync(1000);
      hub.documentEvents.next(remoteEdit([{ c: [{ r: { s: { l: 1, c: 1 }, e: { l: 1, c: 1 } }, t: 'R' }], t: 1000, u: {}, p: [], b: 900 }]));
      expect(editor.getValue()).toBe('R!first');

      fixture.componentRef.setInput('summary', second);
      fixture.detectChanges();

      expect(documentApi.updateDocument).toHaveBeenCalledExactlyOnceWith(WS.id, 'R!first');
    });

    /**
     * Verifies: an unlock queued by a collaborator's edit before the workspace changes does not open the previous
     * document while the next one is still loading, and the next document unlocks as usual once loaded.
     * Interacts with: DocumentService.getDocument (the second workspace's answer held back),
     * NotificationService.documentEvents (DOCUMENT.UPDATED), FakeMonacoEditor (optionUpdates).
     * Data: a collaborator's edit at 0 s, the switch at 3 s, the second document answered at 9 s.
     */
    it('keeps the editor locked while the next document loads, even with an unlock queued', async () => {
      const second = workspace('ws-2222-bbbb', 'Second');
      const secondDoc = new Subject<string>();
      const { fixture, hub } = await renderEditor({
        getDocument: vi.fn((id: string) => (id === second.id ? secondDoc : of('first'))),
      });
      const first = await loadDocument(fixture);
      await unlock(fixture);
      hub.documentEvents.next(remoteEdit([{ c: [{ r: { s: { l: 1, c: 1 }, e: { l: 1, c: 1 } }, t: 'R' }], t: 1000, u: {}, p: [], b: 900 }]));
      await vi.advanceTimersByTimeAsync(3000);

      fixture.componentRef.setInput('summary', second);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(6000);

      expect(fixture.componentInstance.readOnly).toBe(true);
      expect(first.optionUpdates.at(-1)).toEqual({ readOnly: true });

      secondDoc.next('second');
      fixture.detectChanges();
      await fixture.whenStable();
      await unlock(fixture);
      expect(fixture.componentInstance.readOnly).toBe(false);
    });

    /**
     * Verifies: when the workspace changes twice, a late answer for the middle workspace neither loads its document
     * nor unlocks the editor, and the current workspace's document loads when it answers.
     * Interacts with: DocumentService.getDocument (the second and third workspaces' answers held back),
     * FakeMonacoEditor.
     * Data: workspaces one, two and three; two answers during three's 500 ms debounce, then three answers.
     */
    it('ignores a late document for a workspace already switched away from', async () => {
      const two = workspace('ws-2222-bbbb', 'Two');
      const three = workspace('ws-3333-cccc', 'Three');
      const answers = { [two.id]: new Subject<string>(), [three.id]: new Subject<string>() };
      const { fixture } = await renderEditor({
        getDocument: vi.fn((id: string) => answers[id] ?? of('one')),
      });
      const first = await loadDocument(fixture);
      await unlock(fixture);
      fixture.componentRef.setInput('summary', two);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(500);

      fixture.componentRef.setInput('summary', three);
      fixture.detectChanges();
      answers[two.id].next('two');
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(10000);

      expect(monacoHost(fixture).editor).toBe(first);
      expect(first.getValue()).toBe('one');
      expect(fixture.componentInstance.readOnly).toBe(true);

      answers[three.id].next('three');
      fixture.detectChanges();
      await fixture.whenStable();
      expect(monacoHost(fixture).editor!.getValue()).toBe('three');
    });

    /**
     * Verifies: an edit typed while its autosave is in flight stays pending after that save answers, so closing the
     * editor saves the newer text.
     * Interacts with: DocumentService.updateDocument (the autosave answer held back), FakeMonacoEditor.type.
     * Data: "!" typed into "first", the autosave sent; "?" typed, the autosave answers; the editor destroyed.
     */
    it('keeps an edit typed during an autosave pending after the save answers', async () => {
      const { fixture, documentApi } = await renderEditor({ docs: { [WS.id]: 'first' } });
      const reply = new Subject<null>();
      documentApi.updateDocument.mockReturnValueOnce(reply);
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      editor.type('!');
      await vi.advanceTimersByTimeAsync(6000);
      expect(documentApi.updateDocument).toHaveBeenCalledExactlyOnceWith(WS.id, '!first');

      editor.type('?');
      reply.next(null);
      reply.complete();
      fixture.destroy();

      expect(documentApi.updateDocument).toHaveBeenLastCalledWith(WS.id, '!?first');
    });

    /**
     * Verifies: an edit whose autosave is still in flight when the editor closes is saved again on close, since no
     * save has confirmed it.
     * Interacts with: DocumentService.updateDocument (the autosave never answers), FakeMonacoEditor.type.
     * Data: "!" typed into "first", the autosave sent 5 s later, then the editor destroyed.
     */
    it('saves an edit again on close when its autosave has not answered', async () => {
      const { fixture, documentApi } = await renderEditor({ docs: { [WS.id]: 'first' } });
      documentApi.updateDocument.mockReturnValueOnce(NEVER);
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      editor.type('!');
      await vi.advanceTimersByTimeAsync(6000);
      expect(documentApi.updateDocument).toHaveBeenCalledExactlyOnceWith(WS.id, '!first');

      fixture.destroy();

      expect(documentApi.updateDocument).toHaveBeenCalledTimes(2);
      expect(documentApi.updateDocument).toHaveBeenLastCalledWith(WS.id, '!first');
    });

    /**
     * Verifies: an edit not yet autosaved when the editor closes is saved to its document.
     * Interacts with: DocumentService.updateDocument, FakeMonacoEditor.type, the fixture's destroy.
     * Data: "!" typed into the unlocked document, then the editor destroyed 1 s later.
     */
    it('saves an unsaved edit when the editor closes', async () => {
      const { fixture, documentApi } = await renderEditor({ docs: { [WS.id]: 'first' } });
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      editor.type('!');
      await vi.advanceTimersByTimeAsync(1000);

      fixture.destroy();

      expect(documentApi.updateDocument).toHaveBeenCalledExactlyOnceWith(WS.id, '!first');
    });

    /**
     * Verifies: an edit the autosave already sent is not saved again when another workspace loads.
     * Interacts with: DocumentService (getDocument, updateDocument), FakeMonacoEditor.type.
     * Data: "!" typed into the unlocked first document, autosaved after 5 s, then a second workspace set.
     */
    it('does not save an autosaved edit again when another workspace loads', async () => {
      const second = workspace('ws-2222-bbbb', 'Second');
      const { fixture, documentApi } = await renderEditor({ docs: { [WS.id]: 'first', [second.id]: 'second' } });
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      editor.type('!');
      await vi.advanceTimersByTimeAsync(6000);
      expect(documentApi.updateDocument).toHaveBeenCalledExactlyOnceWith(WS.id, '!first');

      fixture.componentRef.setInput('summary', second);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(10000);

      expect(documentApi.updateDocument).toHaveBeenCalledOnce();
    });
  });

  describe('shared editing', () => {
    /**
     * Verifies: local keystrokes are batched every 500 ms and sent to the hub as compact change DTOs.
     * Interacts with: NotificationService.edited, real CollaborationService (toDocumentChangesDTO), FakeMonacoEditor.type.
     * Data: "ab" typed as two keystrokes at 1:1 of the unlocked document.
     */
    it('sends local edits to collaborators in 500 ms batches', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      const start = Date.now();

      editor.type('a');
      editor.type('b');
      expect(hub.edited).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(500);

      expect(hub.edited).toHaveBeenCalledTimes(1);
      const [batch] = hub.edited.mock.calls[0] as [DocumentChangeDTO[]];
      expect(batch.map((d) => d.c)).toEqual([
        [{ r: { s: { l: 1, c: 1 }, e: { l: 1, c: 1 } }, t: 'a' }],
        [{ r: { s: { l: 1, c: 2 }, e: { l: 1, c: 2 } }, t: 'b' }],
      ]);
      expect(batch.every((d) => d.b === start)).toBe(true);
      expect(batch.map((d) => d.u)).toEqual([{}, {}]);
      expect(batch.map((d) => d.p)).toEqual([[], []]);
    });

    /**
     * Verifies: a remote edit is applied to the editor text, is not echoed back to the hub, and is shown in the preview.
     * Interacts with: NotificationService.documentEvents, real CollaborationService, FakeMonacoEditor (getModel().applyEdits).
     * Data: a DOCUMENT.UPDATED event from another author inserting "Welcome. " at 3:1.
     */
    it('applies a collaborator edit to the document', async () => {
      const { fixture, hub, user } = await renderEditor();
      const editor = await loadDocument(fixture);
      await unlock(fixture);

      hub.documentEvents.next(remoteEdit([{ c: [{ r: { s: { l: 3, c: 1 }, e: { l: 3, c: 1 } }, t: 'Welcome. ' }], t: 1000, u: {}, p: [], b: 900 }]));
      await vi.advanceTimersByTimeAsync(500);

      expect(editor.getValue()).toBe('# Lab\n\nWelcome. Start here.');
      expect(hub.edited).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: PREVIEW }));
      expect(screen.getByText('Welcome. Start here.')).toBeInTheDocument();
    });

    /**
     * Verifies: after a collaborator's edit, local edits carry that collaborator's last timestamp (by uid prefix) so the other side can transform them.
     * Interacts with: NotificationService (documentEvents, edited), real CollaborationService.
     * Data: a remote edit stamped 1000 from uid bbbbbbbb-2222, then a local keystroke.
     */
    it('stamps local edits with the last edit heard from each collaborator', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      hub.documentEvents.next(remoteEdit([{ c: [{ r: { s: { l: 1, c: 1 }, e: { l: 1, c: 1 } }, t: 'R' }], t: 1000, u: {}, p: [], b: 900 }]));

      editor.type('L');
      await vi.advanceTimersByTimeAsync(500);

      const [batch] = hub.edited.mock.calls[0] as [DocumentChangeDTO[]];
      expect(batch[0].u).toEqual({ bbbbbbbb: 1000 });
    });

    /**
     * Verifies: a remote edit at the same spot as a local edit made after it is shifted past the local text (the transformation log).
     * Interacts with: real CollaborationService (storeTransformationLog, applyTransformations), NotificationService.documentEvents.
     * Data: local "AB" typed at 1:1, then a remote insert of "X" at 1:3 that began after the local typing and has not seen it.
     */
    it('transforms a collaborator edit against unseen local edits', async () => {
      const { fixture, hub } = await renderEditor({ docs: { [WS.id]: 'abcd' } });
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      const begin = Date.now();

      editor.type('AB');
      hub.documentEvents.next(remoteEdit([{ c: [{ r: { s: { l: 1, c: 3 }, e: { l: 1, c: 3 } }, t: 'X' }], t: begin + 10, u: {}, p: [{ l: 1, c: 3 }], b: begin + 5 }]));

      expect(editor.getValue()).toBe('ABabXcd');
    });

    /**
     * Verifies: a collaborator's edit makes a locked editor writable 5 s later (the document is live).
     * Interacts with: NotificationService.documentEvents, FakeMonacoEditor.updateOptions.
     * Data: a DOCUMENT.UPDATED event 3 s after the editor initialized (before it unlocks).
     */
    it('unlocks the editor 5 s after a collaborator edit', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);

      await vi.advanceTimersByTimeAsync(3000);
      hub.documentEvents.next(remoteEdit([{ c: [{ r: { s: { l: 1, c: 1 }, e: { l: 1, c: 1 } }, t: 'R' }], t: 1000, u: {}, p: [], b: 900 }]));
      await vi.advanceTimersByTimeAsync(4000);
      fixture.detectChanges();
      expect(screen.getByLabelText(READ_ONLY)).toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(1000);
      fixture.detectChanges();
      expect(screen.queryByLabelText(READ_ONLY)).not.toBeInTheDocument();
      expect(editor.optionUpdates).toEqual([{ readOnly: false }]);
    });

    /**
     * Verifies: a collaborator's cursor is drawn as cursor and top-box decorations in their color, with their name on hover.
     * Interacts with: NotificationService.documentEvents (DOCUMENT.CURSOR), FakeMonacoEditor.deltaDecorations.
     * Data: actor "Other Author" (color info) with a cursor at 2:4.
     */
    it('shows a collaborator cursor as decorations', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);

      hub.documentEvents.next({ action: 'DOCUMENT.CURSOR', actor: OTHER, model: [{ s: { l: 2, c: 4 }, e: { l: 2, c: 4 } }] });

      const at = { startLineNumber: 2, startColumn: 4, endLineNumber: 2, endColumn: 4 };
      expect(editor.decorations).toEqual([
        { range: at, options: { isWholeLine: false, stickiness: 1, className: 'bg-info editor-cursor editor-cursor-between', hoverMessage: { value: 'Other Author' } } },
        { range: at, options: { isWholeLine: false, stickiness: 1, className: 'bg-info editor-top' } },
      ]);
    });

    /**
     * Verifies: a collaborator's selection adds a selection decoration, and the cursor sits at its start for a right-to-left selection.
     * Interacts with: NotificationService.documentEvents (DOCUMENT.CURSOR), FakeMonacoEditor.deltaDecorations.
     * Data: a right-to-left selection from 1:1 to 1:6 (cursor at column 1, no "between" class).
     */
    it('shows a collaborator selection with the cursor at its head', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);

      hub.documentEvents.next({ action: 'DOCUMENT.CURSOR', actor: OTHER, model: [{ s: { l: 1, c: 1 }, e: { l: 1, c: 6 }, r: true }] });

      const head = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 };
      expect(editor.decorations).toEqual([
        { range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 6 }, options: { isWholeLine: false, stickiness: 1, className: 'bg-info editor-selection' } },
        { range: head, options: { isWholeLine: false, stickiness: 1, className: 'bg-info editor-cursor ', hoverMessage: { value: 'Other Author' } } },
        { range: head, options: { isWholeLine: false, stickiness: 1, className: 'bg-info editor-top' } },
      ]);
    });

    /**
     * Verifies: a collaborator who goes offline has their cursor removed.
     * Interacts with: NotificationService (documentEvents, state$ actors), FakeMonacoEditor.deltaDecorations.
     * Data: Other Author's cursor at 2:4, then a hub state listing them offline.
     */
    it('removes the cursor of a collaborator who goes offline', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);
      hub.documentEvents.next({ action: 'DOCUMENT.CURSOR', actor: OTHER, model: [{ s: { l: 2, c: 4 }, e: { l: 2, c: 4 } }] });

      hub.state$.next({ ...hub.state$.value, actors: [{ ...OTHER, online: false }] });

      expect(editor.decorations).toEqual([]);
    });

    /**
     * Verifies: the local cursor is sent to the hub at most once a second, starting with the default selection, and an arriving collaborator gets the current one.
     * Interacts with: NotificationService (cursorChanged, presenceEvents), FakeMonacoEditor.select.
     * Data: the cursor moved to a selection 2:1-2:5, then a PRESENCE.ARRIVED event.
     */
    it('sends the local cursor to collaborators', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);
      await vi.advanceTimersByTimeAsync(1000);
      expect(hub.cursorChanged).toHaveBeenLastCalledWith([{ s: { l: 1, c: 1 }, e: { l: 1, c: 1 }, r: false }]);
      hub.cursorChanged.mockClear();

      editor.select([{ startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 5 }]);
      expect(hub.cursorChanged).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(hub.cursorChanged).toHaveBeenCalledTimes(1);
      expect(hub.cursorChanged).toHaveBeenLastCalledWith([{ s: { l: 2, c: 1 }, e: { l: 2, c: 5 }, r: false }]);

      hub.presenceEvents.next({ action: 'PRESENCE.ARRIVED', actor: OTHER });
      await vi.advanceTimersByTimeAsync(1000);
      expect(hub.cursorChanged).toHaveBeenCalledTimes(2);
      expect(hub.cursorChanged).toHaveBeenLastCalledWith([{ s: { l: 2, c: 1 }, e: { l: 2, c: 5 }, r: false }]);
    });

    /**
     * Verifies: leaving the editor clears the local cursor for collaborators.
     * Interacts with: NotificationService.cursorChanged, the component's destroy.
     * Data: the loaded editor, then the fixture destroyed.
     */
    it('clears the local cursor for collaborators when the editor closes', async () => {
      const { fixture, hub } = await renderEditor();
      await loadDocument(fixture);
      hub.cursorChanged.mockClear();

      fixture.destroy();

      expect(hub.cursorChanged).toHaveBeenCalledWith([]);
    });
  });

  describe('saved by another author', () => {
    /**
     * Verifies: a newer DOCUMENT.SAVED with different text replaces the editor text and keeps the local cursor where it was.
     * Interacts with: NotificationService.documentEvents, FakeMonacoEditor (setValue, restoreViewState).
     * Data: cursor at 3:3, then a save stamped 2000 with text "Saved elsewhere".
     */
    it('replaces the text with a newer saved version', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);
      editor.select([{ startLineNumber: 3, startColumn: 3, endLineNumber: 3, endColumn: 3 }]);

      hub.documentEvents.next({ action: 'DOCUMENT.SAVED', actor: OTHER, model: { timestamp: 2000, text: 'Saved elsewhere' } });

      expect(editor.getValue()).toBe('Saved elsewhere');
      expect(editor.getPosition()).toEqual({ lineNumber: 3, column: 3 });
    });

    /**
     * Verifies: a DOCUMENT.SAVED no newer than the last one applied is ignored.
     * Interacts with: NotificationService.documentEvents, FakeMonacoEditor.getValue.
     * Data: a save stamped 2000 ("v2"), then one stamped 1500 ("v1").
     */
    it('ignores an older saved version', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);

      hub.documentEvents.next({ action: 'DOCUMENT.SAVED', actor: OTHER, model: { timestamp: 2000, text: 'v2' } });
      hub.documentEvents.next({ action: 'DOCUMENT.SAVED', actor: OTHER, model: { timestamp: 1500, text: 'v1' } });

      expect(editor.getValue()).toBe('v2');
    });

    /**
     * Verifies: a saved version that arrives while the user is typing does not overwrite their edits.
     * Interacts with: NotificationService.documentEvents, FakeMonacoEditor.type.
     * Data: "x" typed (edit in progress for 3 s after the last batch), then a save with other text.
     */
    it('keeps local edits in progress when a saved version arrives', async () => {
      const { fixture, hub } = await renderEditor();
      const editor = await loadDocument(fixture);
      await unlock(fixture);
      editor.type('x');
      await vi.advanceTimersByTimeAsync(500);

      hub.documentEvents.next({ action: 'DOCUMENT.SAVED', actor: OTHER, model: { timestamp: Date.now(), text: 'theirs' } });

      expect(editor.getValue()).toBe('x# Lab\n\nStart here.');
    });
  });

  describe('images and preview', () => {
    /**
     * Verifies: the Images toggle shows the image manager for this workspace, and an added image is inserted at the cursor and the editor refocused.
     * Interacts with: ImageManagerStub (guid input, added output), FakeMonacoEditor (executeEdits, focus).
     * Data: cursor at 1:6; the image manager emits "![diagram](/img/d.png)".
     */
    it('inserts an image from the image manager at the cursor', async () => {
      const { fixture, user } = await renderEditor();
      const editor = await loadDocument(fixture);
      const manager = fixture.debugElement.query(By.directive(ImageManagerStub));
      expect(manager.componentInstance.guid).toBe(WS.id);
      expect(manager.nativeElement).not.toBeVisible();

      await user.click(screen.getByRole('button', { name: IMAGES }));
      expect(manager.nativeElement).toBeVisible();

      editor.select([{ startLineNumber: 1, startColumn: 6, endLineNumber: 1, endColumn: 6 }]);
      const focusBefore = editor.focusCount;
      (manager.componentInstance as ImageManagerStub).added.emit('![diagram](/img/d.png)');

      const range = { startLineNumber: 1, startColumn: 6, endLineNumber: 1, endColumn: 6 };
      expect(editor.executedEdits).toEqual([
        { source: 'image-manager', edits: [{ range: expect.objectContaining(range), text: '\n![diagram](/img/d.png)\n\n', forceMoveMarkers: true }] },
      ]);
      expect(editor.getValue()).toBe('# Lab\n![diagram](/img/d.png)\n\n\n\nStart here.');
      expect(editor.focusCount).toBe(focusBefore + 1);
    });

    /**
     * Verifies: Preview hides the editor and the Images button and renders the document as markdown; toggling back restores the editor.
     * Interacts with: MarkdownComponent (real), ButtonsModule btnCheckbox.
     * Data: the default document "# Lab\n\nStart here.".
     */
    it('toggles between the editor and the markdown preview', async () => {
      const { fixture, user } = await renderEditor();
      await loadDocument(fixture);
      const editorArea = fixture.debugElement.query(By.directive(FakeMonacoEditorComponent)).nativeElement.parentElement;

      await user.click(screen.getByRole('button', { name: PREVIEW }));

      expect(editorArea).not.toBeVisible();
      expect(screen.queryByRole('button', { name: IMAGES })).not.toBeInTheDocument();
      const preview = fixture.nativeElement.querySelector('.preview') as HTMLElement;
      expect(within(preview).getByRole('heading', { level: 1, name: 'Lab' })).toBeInTheDocument();
      expect(within(preview).getByText('Start here.')).toBeInTheDocument();
      expect(screen.getByText('Markdown preview (as players will see it).')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: PREVIEW }));
      expect(editorArea).toBeVisible();
      expect(fixture.nativeElement.querySelector('.preview')).toBeNull();
    });
  });
  describe('markdown preview', () => {
    /** Loads `doc`, opens Preview and returns the rendered markdown element. */
    async function preview(doc: string): Promise<HTMLElement> {
      const { fixture, user } = await renderEditor({ docs: { [WS.id]: doc } });
      await loadDocument(fixture);
      await user.click(screen.getByRole('button', { name: PREVIEW }));
      await fixture.whenStable();
      return fixture.nativeElement.querySelector('.preview markdown') as HTMLElement;
    }

    /**
     * Verifies: headings render as h1/h2 elements without generated ids.
     * Interacts with: MarkdownComponent, markedOptionsFactory, DomSanitizer.
     * Data: "# Title" and "## Part".
     */
    it('renders headings', async () => {
      const html = await preview('# Title\n## Part');

      expect(within(html).getByRole('heading', { level: 1, name: 'Title' })).toBeInTheDocument();
      expect(html.innerHTML).toBe('<h1>Title</h1>\n<h2>Part</h2>\n');
    });

    /**
     * Verifies: straight quotes, dashes and ellipses become typographic ones (smartypants), but not inside code blocks, which keep their language class.
     * Interacts with: markedOptionsFactory (marked-smartypants), DomSanitizer.
     * Data: a sentence with quotes, an apostrophe, "--", "---" and "...", and a bash code block with the same characters.
     */
    it('renders smart punctuation outside code blocks', async () => {
      const html = await preview('He said "hello" -- it\'s done --- ok...\n\n```bash\necho "hi" -- x\n```');

      expect(html.innerHTML).toBe(
        '<p>He said \u201chello\u201d \u2013 it\u2019s done \u2014 ok\u2026</p>\n' +
        '<pre><code class="language-bash">echo "hi" -- x\n</code></pre>\n',
      );
    });

    /**
     * Verifies: tables use the app's striped table markup; cell text is not parsed as markdown and column alignment does not survive sanitizing (current behavior).
     * Interacts with: markedOptionsFactory (table renderer), DomSanitizer (drops style attributes).
     * Data: a three-column table aligned left, center, right, with bold, code and a link in its cells.
     */
    it('renders tables with the app table renderer', async () => {
      const html = await preview('| Left | Center | Right |\n| :--- | :---: | ---: |\n| **b** | `c` | [l](http://x) |');

      // Current behavior.
      expect(html.innerHTML).toBe(
        '<table class="table table-striped"><thead><tr><th>Left</th><th>Center</th><th>Right</th></tr></thead>' +
        '<tbody><tr><td>**b**</td><td>`c`</td><td>[l](http://x)</td></tr></tbody></table>',
      );
    });

    /**
     * Verifies: images render centred and responsive, the title is not rendered, and the wrapping div splits the paragraph (current behavior).
     * Interacts with: markedOptionsFactory (image renderer), DomSanitizer.
     * Data: ![a diagram](img/d.png "T").
     */
    it('renders images with the app image renderer', async () => {
      const html = await preview('![a diagram](img/d.png "T")');

      // Current behavior.
      expect(html.innerHTML).toBe('<p></p><div class="text-center"><img class="img-fluid rounded" src="img/d.png" alt="a diagram"></div><p></p>\n');
    });

    /**
     * Verifies: markup injected through an image's alt text, and script or event handlers in raw HTML, are removed by the sanitizer.
     * Interacts with: markedOptionsFactory (image renderer does not escape alt), DomSanitizer.
     * Data: an image whose alt text closes the attribute and adds onerror; a script tag and a bold tag with onclick.
     */
    it('strips injected attributes and scripts', async () => {
      const html = await preview('![x" onerror="alert(1)](a.png)\n\n<script>alert(1)</script><b onclick="x()">bold</b>');

      const img = html.querySelector('img')!;
      expect(img.getAttribute('alt')).toBe('x');
      expect(img.hasAttribute('onerror')).toBe(false);
      expect(html.querySelector('script')).toBeNull();
      expect(html.querySelector('b')?.hasAttribute('onclick')).toBe(false);
      expect(html.querySelector('b')).toHaveTextContent('bold');
    });

    /**
     * Verifies: blockquotes use the app's class and render their inline markdown, inside an extra paragraph that splits into empty ones (current behavior).
     * Interacts with: markedOptionsFactory (blockquote renderer), DomSanitizer.
     * Data: "> quoted **text**".
     */
    it('renders blockquotes with the app blockquote renderer', async () => {
      const html = await preview('> quoted **text**');

      // Current behavior.
      expect(html.innerHTML).toBe('<blockquote class="blockquote"><p></p><p>quoted <strong>text</strong></p>\n<p></p></blockquote>');
    });

    /**
     * Verifies: emoji shortnames render as emoji in the document preview (the emoji attribute, joypixels).
     * Interacts with: MarkdownComponent emoji, joypixels (test-utils/joypixels.ts).
     * Data: ":smile: :thumbsup:".
     */
    it('renders emoji shortnames', async () => {
      const html = await preview(':smile: :thumbsup:');

      expect(html.innerHTML).toBe('<p>\u{1F604} \u{1F44D}</p>\n');
    });
  });
});
