// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, Input } from '@angular/core';
import { ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, of, throwError, Subject } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { Template, TemplateLink, TemplateSummary } from '../api/gen/models';
import { TemplateService } from '../api/template.service';
import { WorkspaceService } from '../api/workspace.service';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { TemplateSelectorComponent } from './template-selector.component';

@Component({ selector: 'app-error-div', template: '', standalone: false })
class ErrorDivStub {
  @Input() errors: unknown[] = [];
}

const PUBLISHED: TemplateSummary[] = [
  { id: 'p1', name: 'ubuntu-22', description: 'Ubuntu desktop', workspaceId: 'ws-9', workspaceName: 'Linux Set' },
  { id: 'p2', name: 'debian', description: 'Debian server', workspaceId: 'ws-9', workspaceName: 'Linux Set' },
  { id: 'p3', name: 'blank-disk', description: 'Empty disk', workspaceId: '' },
];
const OWN: TemplateSummary[] = [{ id: 't1', name: 'kali', description: 'Attack box', workspaceId: 'ws-1', workspaceName: 'Lab' }];

function linked(link: TemplateLink): Template {
  return {
    id: `copy-of-${link.templateId}`, name: link.templateId, description: '', audience: '', networks: '', iso: '', guestinfo: '',
    parentId: link.templateId, workspaceId: link.workspaceId, replicas: 1, variant: 0, isHidden: false, isLinked: true,
  };
}

describe('TemplateSelectorComponent', () => {
  beforeEach(() => {
    // The list refresh is debounced 250 ms and the "Added" mark clears after 2 s (rxjs async scheduler).
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderSelector(options: { link?: (l: TemplateLink) => Observable<Template>; appErrorHandler?: boolean } = {}) {
    const templateApi = {
      list: vi.fn(() => of(structuredClone(PUBLISHED))),
      link: vi.fn(options.link ?? ((l: TemplateLink) => of(linked(l)))),
    } satisfies ApiStub<TemplateService>;
    const workspaceApi = {
      getWorkspaceTemplates: vi.fn((_id: string) => of(structuredClone(OWN))),
    } satisfies ApiStub<WorkspaceService>;
    const added = vi.fn();
    const user = userEvent.setup();
    const result = await renderComponent(TemplateSelectorComponent, {
      declarations: [ErrorDivStub],
      imports: [FontAwesomeModule, ButtonsModule],
      componentInputs: { workspaceId: 'ws-1' },
      providers: [
        { provide: TemplateService, useValue: templateApi },
        { provide: WorkspaceService, useValue: workspaceApi },
      ],
      on: { added },
      // With appErrorHandler, an error in a template subscription goes to Angular's ErrorHandler as in the
      // app (console.error) instead of being rethrown by TestBed.
      configureTestBed: (tb) => {
        if (options.appErrorHandler) {
          tb.configureTestingModule({ rethrowApplicationErrors: false });
        }
      },
    });
    return { ...result, templateApi, workspaceApi, added, user };
  }

  /** Lets the 250 ms list debounce run and renders. */
  async function settle(fixture: ComponentFixture<TemplateSelectorComponent>) {
    await vi.advanceTimersByTimeAsync(250);
    fixture.detectChanges();
  }

  async function open(fixture: ComponentFixture<TemplateSelectorComponent>, user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'add templates' }));
    await settle(fixture);
  }

  function results(): HTMLElement[] {
    return within(screen.getByRole('list')).getAllByRole('listitem');
  }

  function rowTexts(): string[] {
    return results().map((li) => Array.from(li.children).map((c) => c.textContent?.trim()).filter(Boolean).join(' '));
  }

  function rowOf(name: string): HTMLElement {
    return results().find((li) => within(li).queryByText(name))!;
  }

  /**
   * Verifies: the component mounts for a workspace.
   * Interacts with: getDefaultProviders, TemplateService and WorkspaceService stubs.
   * Data: workspace ws-1.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderSelector();

    expect(fixture.componentInstance).toBeInstanceOf(TemplateSelectorComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the published templates and the workspace's own are loaded once, and nothing is listed until Add Templates is toggled.
   * Interacts with: TemplateService.list, WorkspaceService.getWorkspaceTemplates.
   * Data: workspace ws-1.
   */
  it('loads the published and workspace templates behind the Add Templates toggle', async () => {
    const { templateApi, workspaceApi } = await renderSelector();

    expect(templateApi.list).toHaveBeenCalledWith({ term: '', filter: ['published'] });
    expect(workspaceApi.getWorkspaceTemplates).toHaveBeenCalledWith('ws-1');
    expect(screen.queryByLabelText('search term')).not.toBeInTheDocument();
  });

  /**
   * Verifies: opened, the selector lists every template sorted by name with its description, and published sets of more than one template first.
   * Interacts with: ButtonsModule btnCheckbox, ErrorDivStub errors input.
   * Data: published ubuntu-22 and debian (set "Linux Set", ws-9) and blank-disk; the workspace's own kali.
   */
  it('lists templates and template sets', async () => {
    const { fixture, user } = await renderSelector();

    await open(fixture, user);

    expect(rowTexts()).toEqual([
      'Add (2) Linux Set published template set',
      'Add blank-disk Empty disk',
      'Add debian Debian server',
      'Add kali Attack box',
      'Add ubuntu-22 Ubuntu desktop',
    ]);
    expect(fixture.debugElement.query(By.directive(ErrorDivStub)).componentInstance.errors).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'add templates' }));
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  /**
   * Verifies: the search term filters by name or description, and sets with fewer than two matches drop out.
   * Interacts with: FormsModule ngModel, the 250 ms refresh debounce.
   * Data: "deb", then "desktop".
   */
  it('filters templates by name or description', async () => {
    const { fixture, user } = await renderSelector();
    await open(fixture, user);
    const search = screen.getByLabelText('search term');

    await user.type(search, 'deb');
    await settle(fixture);
    expect(rowTexts()).toEqual(['Add debian Debian server']);

    await user.clear(search);
    await user.type(search, 'desktop');
    await settle(fixture);
    expect(rowTexts()).toEqual(['Add ubuntu-22 Ubuntu desktop']);
  });

  /**
   * Verifies: a search term that is not a valid regular expression ends the list's updates: the error reaches the app's error handler and later terms no longer filter (current behavior).
   * Interacts with: the refresh pipeline (String.match), AsyncPipe, Angular's ErrorHandler (console.error, spied).
   * Data: "c++", then "debian".
   */
  it('stops filtering after a search term that is not a valid pattern', async () => {
    const { fixture, user } = await renderSelector({ appErrorHandler: true });
    await open(fixture, user);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const search = screen.getByLabelText('search term');

    await user.type(search, 'c++');
    await settle(fixture);
    await user.clear(search);
    await user.type(search, 'debian');
    await settle(fixture);

    // Current behavior.
    expect(consoleError.mock.calls).toEqual([['ERROR', expect.any(SyntaxError)]]);
    expect(rowTexts()).toHaveLength(5);
  });

  /**
   * Verifies: Add links the template into this workspace, emits the new template, and marks the row Added for 2 s.
   * Interacts with: TemplateService.link, the added output.
   * Data: debian (p2) added to ws-1.
   */
  it('adds a template to the workspace', async () => {
    const { fixture, templateApi, added, user } = await renderSelector();
    await open(fixture, user);

    await user.click(within(rowOf('debian')).getByRole('button', { name: 'Add' }));

    expect(templateApi.link).toHaveBeenCalledWith({ workspaceId: 'ws-1', templateId: 'p2' });
    expect(added).toHaveBeenCalledWith(linked({ workspaceId: 'ws-1', templateId: 'p2' }));
    expect(within(rowOf('debian')).getByText('Added')).toBeInTheDocument();
    expect(within(rowOf('debian')).queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(2000);
    fixture.detectChanges();
    expect(within(rowOf('debian')).getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });

  /**
   * Verifies: a failed link is shown through the error list, emits nothing and leaves the row's Add button.
   * Interacts with: TemplateService.link (errors), ErrorDivStub errors input, the added output.
   * Data: link fails with "Template limit reached".
   */
  it('reports a failed add and keeps the row ready to add', async () => {
    const failure = new Error('Template limit reached');
    const { fixture, added, user } = await renderSelector({ link: () => throwError(() => failure) });
    await open(fixture, user);

    await user.click(within(rowOf('debian')).getByRole('button', { name: 'Add' }));

    expect(fixture.debugElement.query(By.directive(ErrorDivStub)).componentInstance.errors).toEqual([failure]);
    expect(added).not.toHaveBeenCalled();
    expect(within(rowOf('debian')).queryByText('Added')).not.toBeInTheDocument();
    expect(within(rowOf('debian')).getByRole('button', { name: 'Add' })).toBeEnabled();
  });

  /**
   * Verifies: a failed add leaves a later add's row alone while that add is still waiting its turn.
   * Interacts with: TemplateService.link (the first link held back, then failing), the added output.
   * Data: Add on ubuntu-22, then Add on debian; ubuntu-22's link fails, then debian's succeeds.
   */
  it('keeps a queued add marked when an earlier add fails', async () => {
    const first = new Subject<Template>();
    const { fixture, added, user } = await renderSelector({
      link: (l) => (l.templateId === 'p1' ? first : of(linked(l))),
    });
    await open(fixture, user);

    await user.click(within(rowOf('ubuntu-22')).getByRole('button', { name: 'Add' }));
    await user.click(within(rowOf('debian')).getByRole('button', { name: 'Add' }));
    first.error(new Error('Template limit reached'));
    fixture.detectChanges();

    expect(added).toHaveBeenCalledExactlyOnceWith(linked({ workspaceId: 'ws-1', templateId: 'p2' }));
    expect(within(rowOf('debian')).getByText('Added')).toBeInTheDocument();
    expect(within(rowOf('debian')).queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: adding a template set links each of its templates in turn and emits each, while the set's own button stays (current behavior).
   * Interacts with: TemplateService.link (concatMap), the added output.
   * Data: set "Linux Set" (ubuntu-22 p1, debian p2).
   */
  it('adds every template of a set', async () => {
    const { fixture, templateApi, added, user } = await renderSelector();
    await open(fixture, user);

    await user.click(within(rowOf('Linux Set')).getByRole('button', { name: 'Add (2)' }));

    expect(templateApi.link.mock.calls).toEqual([[{ workspaceId: 'ws-1', templateId: 'p1' }], [{ workspaceId: 'ws-1', templateId: 'p2' }]]);
    expect(added.mock.calls).toEqual([
      [linked({ workspaceId: 'ws-1', templateId: 'p1' })],
      [linked({ workspaceId: 'ws-1', templateId: 'p2' })],
    ]);
    expect(within(rowOf('Linux Set')).getByRole('button', { name: 'Add (2)' })).toBeInTheDocument();
  });
});
