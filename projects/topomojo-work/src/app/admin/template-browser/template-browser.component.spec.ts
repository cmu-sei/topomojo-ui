// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Params } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { Observable, of, throwError } from 'rxjs';
import { Template, TemplateClone, TemplateDetail, TemplateSearch, TemplateSummary } from '../../api/gen/models';
import { TemplateService } from '../../api/template.service';
import { activatedRouteStub } from '../../test-utils/activated-route';
import { ApiStub } from '../../test-utils/api-stub';
import { renderComponent } from '../../test-utils/render-component';
import { ConfirmButtonComponent } from '../../utility/confirm-button/confirm-button.component';
import { TemplateBrowserComponent } from './template-browser.component';

@Component({ selector: 'app-pager', template: '', standalone: false })
class PagerStub {
  @Input() skip = 0;
  @Input() take = 0;
  @Input() count = 0;
  @Output() changed = new EventEmitter<number>();
}

@Component({ selector: 'app-vm-controller', template: '', standalone: false })
class VmControllerStub {
  @Input() template: unknown;
}

@Component({ selector: 'app-template-detail-form', template: '', standalone: false })
class TemplateDetailFormStub {
  @Input() template!: TemplateDetail;
  @Input() linked = true;
}

const summaries = (): TemplateSummary[] => [
  {
    id: 't-kali', name: 'kali', workspaceId: 'ws-1', workspaceName: 'Red Team', whenCreated: '2026-03-01T00:00:00Z',
    parentId: 't-base', parentName: 'kali-base', isLinked: true, audience: 'blue',
  },
  { id: 't-base', name: 'kali-base', workspaceId: '', isPublished: true, whenCreated: '2026-01-01T00:00:00Z' },
  {
    id: 't-win', name: 'Win10', workspaceId: 'ws-2', workspaceName: 'Blue Team', whenCreated: '2026-02-01T00:00:00Z',
    parentId: 't-winbase', parentName: 'win-base', isLinked: false,
  },
];

describe('TemplateBrowserComponent', () => {
  // The list loads through debounceTime(500) and a 60 s interval, which rxjs
  // schedules with setInterval and measures with Date.now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  interface Options {
    queryParams?: Params;
    favorites?: string[];
    favorite?: () => Observable<void>;
  }

  async function renderTemplates(options: Options = {}) {
    const searches: TemplateSearch[] = [];
    const templateApi = {
      list: vi.fn((search: TemplateSearch) => {
        searches.push(structuredClone(search));
        return of(summaries());
      }),
      loadDetail: vi.fn((id: string) => of<TemplateDetail>({ id, name: `detail of ${id}`, detail: '{}' })),
      delete: vi.fn((_id: string) => of(null)),
      createDetail: vi.fn((_model: TemplateDetail) => of<TemplateDetail>({ id: 't-new', name: 'template' })),
      clone: vi.fn((_model: TemplateClone) => of({ id: 't-copy' } as Template)),
      listTemplateFavorites: vi.fn(() => of(options.favorites ?? [])),
      favoriteTemplate: vi.fn(options.favorite ?? ((_id: string) => of(undefined))),
      unfavoriteTemplate: vi.fn((_id: string) => of(undefined)),
    } satisfies ApiStub<TemplateService>;
    const result = await renderComponent(TemplateBrowserComponent, {
      declarations: [PagerStub, VmControllerStub, TemplateDetailFormStub, ConfirmButtonComponent],
      imports: [FontAwesomeModule, TooltipModule],
      providers: [
        { provide: TemplateService, useValue: templateApi },
        { provide: ActivatedRoute, useValue: activatedRouteStub(options.queryParams ?? {}).route },
      ],
    });
    await settle(result.fixture);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    return { ...result, templateApi, searches, user };
  }

  async function settle(fixture: { detectChanges: () => void }) {
    await vi.advanceTimersByTimeAsync(500);
    fixture.detectChanges();
  }

  function rows(container: Element): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>('.workspace-row'));
  }

  function names(container: Element): string[] {
    return rows(container).map((r) => r.querySelector('.template-name')?.textContent?.trim() ?? '');
  }

  function row(container: Element, name: string): HTMLElement {
    return rows(container).find((r) => r.querySelector('.template-name')?.textContent?.trim() === name) as HTMLElement;
  }

  /**
   * Verifies: templates are listed oldest first, and the favorites are read once and pinned.
   * Interacts with: TemplateService.list, TemplateService.listTemplateFavorites.
   * Data: three templates created in January, February and March; no favorites.
   */
  it('lists the templates oldest first', async () => {
    const { templateApi, container } = await renderTemplates();

    expect(templateApi.listTemplateFavorites).toHaveBeenCalledTimes(1);
    expect(templateApi.list).toHaveBeenCalledTimes(1);
    expect(names(container)).toEqual(['kali-base', 'Win10', 'kali']);
  });

  /**
   * Verifies: the term query parameter becomes the first search's term.
   * Interacts with: ActivatedRoute.snapshot.queryParams, TemplateService.list.
   * Data: ?term=ws-1.
   */
  it('starts with the term from the query string', async () => {
    const { searches } = await renderTemplates({ queryParams: { term: 'ws-1' } });

    expect(searches[0]).toEqual({ term: 'ws-1', skip: 0, take: 100 });
    expect(screen.getByRole('searchbox', { name: 'search templates' })).toHaveValue('ws-1');
  });

  /**
   * Verifies: a published template shows the Published badge and an unpublished one does not.
   * Interacts with: the isPublished flag.
   * Data: kali-base published, kali not.
   */
  it('marks only published templates as published', async () => {
    const { container } = await renderTemplates();

    expect(within(row(container, 'kali-base')).getByText('Published')).toBeInTheDocument();
    expect(within(row(container, 'kali')).queryByText('Published')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a template's audience shows as a badge only when it has one.
   * Interacts with: the audience field.
   * Data: kali has audience "blue"; Win10 has none.
   */
  it('shows the audience badge only for templates with an audience', async () => {
    const { container } = await renderTemplates();

    expect(within(row(container, 'kali')).getByText('blue')).toBeInTheDocument();
    expect(within(row(container, 'Win10')).queryByLabelText('Audience scope for launching/deploying.')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a linked template shows its parent as linked, an unlinked copy as a copy, and a template
   * without a parent shows no parent pill.
   * Interacts with: the parentId, parentName and isLinked fields.
   * Data: kali linked to kali-base; Win10 an unlinked copy of win-base; kali-base with no parent.
   */
  it('shows how each template relates to its parent', async () => {
    const { container } = await renderTemplates();

    expect(within(row(container, 'kali')).getByLabelText('Linked to parent template: kali-base')).toBeInTheDocument();
    expect(within(row(container, 'kali')).getByLabelText('Linked template')).toBeInTheDocument();
    expect(within(row(container, 'Win10')).getByLabelText('Unlinked copy of: win-base')).toBeInTheDocument();
    expect(within(row(container, 'Win10')).getByLabelText('Unlinked template')).toBeInTheDocument();
    expect(row(container, 'kali-base').querySelector('.template-parent-pill')).toBeNull();
  });

  /**
   * Verifies: the link icon's title ("Linked template") is not rendered, because fa-icon's own title
   * binding replaces it (current behavior).
   * Interacts with: the Font Awesome icon in the parent pill.
   * Data: kali, linked to kali-base.
   */
  it('renders the parent link icon without its title (current behavior)', async () => {
    const { container } = await renderTemplates();

    const icon = within(row(container, 'kali')).getByLabelText('Linked template');
    // Current behavior; see the defects list.
    expect(icon).not.toHaveAttribute('title');
    expect(within(row(container, 'kali')).queryByTitle('Linked template')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a workspace template links to its workspace's Templates tab with a workspace filter, and a
   * stock template says so with neither.
   * Interacts with: the workspaceId field, the real router link.
   * Data: kali in ws-1 "Red Team"; kali-base with no workspace.
   */
  it('links workspace templates to their workspace and labels stock templates', async () => {
    const { container } = await renderTemplates();
    const kali = row(container, 'kali');
    const base = row(container, 'kali-base');

    expect(within(kali).getByRole('link', { name: 'Red Team' })).toHaveAttribute('href', '/topo/ws-1/templates');
    expect(within(kali).getByRole('button', { name: 'Filter to templates from this workspace.' })).toBeInTheDocument();
    expect(within(kali).getByRole('button', { name: 'Filter by this parent template.' })).toBeInTheDocument();
    expect(within(base).getByText('Stock Template')).toBeInTheDocument();
    expect(within(base).queryByRole('link')).not.toBeInTheDocument();
    expect(within(base).queryByRole('button', { name: 'Filter to templates from this workspace.' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: typing a term reloads the list from the first page with that term.
   * Interacts with: the search box, TemplateService.list.
   * Data: term "win".
   */
  it('searches by the typed term', async () => {
    const { fixture, searches, user } = await renderTemplates();

    await user.type(screen.getByRole('searchbox', { name: 'search templates' }), 'win');
    await settle(fixture);

    expect(searches).toHaveLength(2);
    expect(searches[1]).toEqual({ term: 'win', skip: 0, take: 100 });
  });

  /**
   * Verifies: the published filter reloads with only published templates and says it is on; a second
   * click turns it off.
   * Interacts with: the published filter button, TemplateService.list.
   * Data: the filter turned on, then off.
   */
  it('filters to published templates and back', async () => {
    const { fixture, searches, user } = await renderTemplates();

    await user.click(screen.getByRole('button', { name: 'Filter to published templates only.' }));
    await settle(fixture);
    expect(searches[1]).toEqual(expect.objectContaining({ filter: ['published'], skip: 0 }));

    await user.click(screen.getByRole('button', { name: 'Showing published templates. Click to show all.' }));
    await settle(fixture);
    expect(searches[2]).toEqual(expect.objectContaining({ filter: [] }));
  });

  /**
   * Verifies: the parent filter reloads with the parent's id and shows a clear button naming it; clearing
   * reloads without it.
   * Interacts with: the parent filter button, the clear button, TemplateService.list.
   * Data: kali's parent kali-base (t-base).
   */
  it('filters by a parent template and clears the filter', async () => {
    const { fixture, searches, user, container } = await renderTemplates();
    expect(screen.queryByRole('button', { name: 'Clear the parent-template filter.' })).not.toBeInTheDocument();

    await user.click(within(row(container, 'kali')).getByRole('button', { name: 'Filter by this parent template.' }));
    await settle(fixture);

    expect(searches[1]).toEqual(expect.objectContaining({ pid: 't-base', skip: 0 }));
    const clear = screen.getByRole('button', { name: 'Clear the parent-template filter.' });
    expect(clear).toHaveTextContent('parent[kali-base]');

    await user.click(clear);
    await settle(fixture);
    expect(searches[2].pid).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Clear the parent-template filter.' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: the workspace filter puts the workspace id in the search box and reloads with it.
   * Interacts with: the workspace filter button, TemplateService.list.
   * Data: kali's workspace ws-1.
   */
  it('filters to a workspace by its id', async () => {
    const { fixture, searches, user, container } = await renderTemplates();

    await user.click(within(row(container, 'kali')).getByRole('button', { name: 'Filter to templates from this workspace.' }));
    await settle(fixture);

    expect(searches[1]).toEqual(expect.objectContaining({ term: 'ws-1', skip: 0 }));
    expect(screen.getByRole('searchbox', { name: 'search templates' })).toHaveValue('ws-1');
  });

  /**
   * Verifies: View loads the template detail and opens the VM controller and the detail form, passing
   * linked as the template's isLinked; View again closes it.
   * Interacts with: TemplateService.loadDetail, VmControllerStub, TemplateDetailFormStub.
   * Data: kali, which is linked.
   */
  it('opens a linked template with a linked detail form', async () => {
    const { fixture, templateApi, user, container } = await renderTemplates();
    const kali = row(container, 'kali');
    const view = within(kali).getByRole('button', { name: 'Expand to view template details and VM controls.' });

    await user.click(view);

    expect(templateApi.loadDetail).toHaveBeenCalledWith('t-kali');
    expect(within(kali).getByText('detail of t-kali')).toBeInTheDocument();
    expect(within(kali).getByText(/no isolation checking outside of a workspace/)).toBeInTheDocument();
    const vm = fixture.debugElement.query(By.directive(VmControllerStub)).componentInstance as VmControllerStub;
    expect(vm.template).toEqual(expect.objectContaining({ id: 't-kali' }));
    const form = fixture.debugElement.query(By.directive(TemplateDetailFormStub)).componentInstance as TemplateDetailFormStub;
    expect(form.template).toEqual({ id: 't-kali', name: 'detail of t-kali', detail: '{}' });
    expect(form.linked).toBe(true);

    await user.click(view);
    expect(fixture.debugElement.query(By.directive(TemplateDetailFormStub))).toBeNull();
  });

  /**
   * Verifies: an unlinked template opens its detail form with linked false.
   * Interacts with: TemplateDetailFormStub's linked input.
   * Data: Win10, an unlinked copy.
   */
  it('opens an unlinked template with an unlinked detail form', async () => {
    const { fixture, user, container } = await renderTemplates();

    await user.click(within(row(container, 'Win10')).getByRole('button', { name: 'Expand to view template details and VM controls.' }));

    const form = fixture.debugElement.query(By.directive(TemplateDetailFormStub)).componentInstance as TemplateDetailFormStub;
    expect(form.linked).toBe(false);
  });

  /**
   * Verifies: create makes a template named "template", lists it first and opens it.
   * Interacts with: TemplateService.createDetail, TemplateService.loadDetail.
   * Data: the API returns t-new.
   */
  it('creates a template and opens it', async () => {
    const { fixture, templateApi, user, container } = await renderTemplates();

    await user.click(screen.getByRole('button', { name: 'Create a new template.' }));

    expect(templateApi.createDetail).toHaveBeenCalledWith({ name: 'template' });
    expect(names(container)[0]).toBe('template');
    expect(templateApi.loadDetail).toHaveBeenCalledWith('t-new');
    expect(fixture.debugElement.query(By.directive(TemplateDetailFormStub))).not.toBeNull();
  });

  /**
   * Verifies: Clone copies the template and reloads the list.
   * Interacts with: TemplateService.clone, TemplateService.list.
   * Data: kali.
   */
  it('clones a template and reloads the list', async () => {
    const { fixture, templateApi, user, container } = await renderTemplates();

    await user.click(within(row(container, 'kali')).getByRole('button', { name: 'Clone this template to create a copy.' }));
    await settle(fixture);

    expect(templateApi.clone).toHaveBeenCalledWith({ id: 't-kali' });
    expect(templateApi.list).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: confirming Delete deletes the template and removes its row.
   * Interacts with: real ConfirmButtonComponent, TemplateService.delete.
   * Data: Win10.
   */
  it('deletes a template once confirmed', async () => {
    const { templateApi, user, container } = await renderTemplates();
    const win = row(container, 'Win10');

    await user.click(within(win).getByRole('button', { name: 'Delete this template.' }));
    await user.click(within(win).getByRole('button', { name: 'Confirm' }));

    expect(templateApi.delete).toHaveBeenCalledWith('t-win');
    expect(names(container)).toEqual(['kali-base', 'kali']);
  });

  /**
   * Verifies: the name header sorts A to Z ignoring case, and again Z to A; the date header then starts
   * newest first.
   * Interacts with: the sort headers.
   * Data: kali, kali-base and Win10.
   */
  it('sorts by name and by created date', async () => {
    const { user, container } = await renderTemplates();
    const byName = screen.getByRole('button', { name: 'Sort by template name.' });

    await user.click(byName);
    expect(names(container)).toEqual(['kali', 'kali-base', 'Win10']);
    await user.click(byName);
    expect(names(container)).toEqual(['Win10', 'kali-base', 'kali']);

    await user.click(screen.getByRole('button', { name: 'Sort by created date.' }));
    expect(names(container)).toEqual(['kali', 'Win10', 'kali-base']);
  });

  /**
   * Verifies: favorites from the API are pinned to the top with an Unfavorite button.
   * Interacts with: TemplateService.listTemplateFavorites.
   * Data: kali (the newest) is a favorite.
   */
  it('pins favorite templates to the top', async () => {
    const { container } = await renderTemplates({ favorites: ['t-kali'] });

    expect(names(container)).toEqual(['kali', 'kali-base', 'Win10']);
    expect(within(row(container, 'kali')).getByRole('button', { name: 'Unfavorite template' })).toBeInTheDocument();
    expect(within(row(container, 'Win10')).getByRole('button', { name: 'Favorite template' })).toBeInTheDocument();
  });

  /**
   * Verifies: starring a template favorites it and pins it; unstarring unfavorites it.
   * Interacts with: TemplateService.favoriteTemplate, TemplateService.unfavoriteTemplate.
   * Data: Win10 starred, then unstarred.
   */
  it('favorites and unfavorites a template', async () => {
    const { templateApi, user, container } = await renderTemplates();

    await user.click(within(row(container, 'Win10')).getByRole('button', { name: 'Favorite template' }));
    expect(templateApi.favoriteTemplate).toHaveBeenCalledWith('t-win');
    expect(names(container)[0]).toBe('Win10');

    await user.click(within(row(container, 'Win10')).getByRole('button', { name: 'Unfavorite template' }));
    expect(templateApi.unfavoriteTemplate).toHaveBeenCalledWith('t-win');
    expect(names(container)).toEqual(['kali-base', 'Win10', 'kali']);
  });

  /**
   * Verifies: a failed favorite request unpins the template again.
   * Interacts with: TemplateService.favoriteTemplate (fails).
   * Data: Win10 starred; the request fails.
   */
  it('unpins the template when favoriting fails', async () => {
    const { fixture, user, container } = await renderTemplates({ favorite: () => throwError(() => new Error('500')) });

    await user.click(within(row(container, 'Win10')).getByRole('button', { name: 'Favorite template' }));
    fixture.detectChanges();

    expect(names(container)).toEqual(['kali-base', 'Win10', 'kali']);
    expect(screen.queryByRole('button', { name: 'Unfavorite template' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: the pagers get the page and its count, a pager's changed output loads that page, and the
   * list reloads every minute.
   * Interacts with: PagerStub inputs and changed output, TemplateService.list, the 60 s interval.
   * Data: three templates; the top pager emits 100.
   */
  it('pages through the list and reloads every minute', async () => {
    const { fixture, templateApi, searches } = await renderTemplates();
    const pagers = fixture.debugElement.queryAll(By.directive(PagerStub)).map((d) => d.componentInstance as PagerStub);
    expect(pagers.map((p) => [p.skip, p.take, p.count])).toEqual([[0, 100, 3], [0, 100, 3]]);

    pagers[0].changed.emit(100);
    await settle(fixture);
    expect(searches[1]).toEqual(expect.objectContaining({ skip: 100, take: 100 }));
    expect(pagers[1].skip).toBe(100);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(templateApi.list).toHaveBeenCalledTimes(3);
  });
});
