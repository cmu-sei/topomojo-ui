// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { By } from '@angular/platform-browser';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { AlertModule } from 'ngx-bootstrap/alert';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { of } from 'rxjs';
import { ApiUser, ChangedUser, UserSearch } from '../../api/gen/models';
import { ProfileService } from '../../api/profile.service';
import { ApiStub } from '../../test-utils/api-stub';
import { renderComponent } from '../../test-utils/render-component';
import { apiUser } from '../../test-utils/signed-in-user';
import { ClipspanComponent } from '../../utility/clipspan/clipspan.component';
import { ConfirmButtonComponent } from '../../utility/confirm-button/confirm-button.component';
import { ShortDatePipe } from '../../utility/short-date.pipe';
import { UserBrowserComponent } from './user-browser.component';

@Component({ selector: 'app-pager', template: '', standalone: false })
class PagerStub {
  @Input() skip = 0;
  @Input() take = 0;
  @Input() count = 0;
  @Output() changed = new EventEmitter<number>();
}

@Component({ selector: 'app-apikeys', template: '', standalone: false })
class ApikeysStub {
  @Input() id = '';
}

@Component({ selector: 'app-user-role-badge', template: '', standalone: false })
class UserRoleBadgeStub {
  @Input() user!: ApiUser;
}

const users = (): ApiUser[] => [
  apiUser({ id: 'u-ada', name: 'Ada', role: 'administrator', appRole: 'administrator', isAdmin: true, whenCreated: '2026-01-10T00:00:00Z' }),
  apiUser({ id: 'u-bot', name: 'grader-bot', role: 'observer', appRole: 'observer', serviceAccountClientId: 'grader-client', whenCreated: '2026-03-10T00:00:00Z' }),
  apiUser({ id: 'u-cy', name: 'Cy', role: 'creator', appRole: 'creator', whenCreated: '2026-02-10T00:00:00Z' }),
];

describe('UserBrowserComponent', () => {
  // The list loads through debounceTime(500) and a 60 s interval, which rxjs
  // schedules with setInterval and measures with Date.now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderUsers(list: () => ApiUser[] = users) {
    const searches: UserSearch[] = [];
    const profileApi = {
      list: vi.fn((search: UserSearch) => {
        searches.push(structuredClone(search));
        return of(list());
      }),
      listScopes: vi.fn(() => of(['red', 'blue'])),
      update: vi.fn((model: ChangedUser) => of(apiUser({ id: 'u-new', name: model.name ?? '' }))),
      delete: vi.fn((_id: string) => of(null)),
    } satisfies ApiStub<ProfileService>;
    const result = await renderComponent(UserBrowserComponent, {
      declarations: [PagerStub, ApikeysStub, UserRoleBadgeStub, ClipspanComponent, ConfirmButtonComponent, ShortDatePipe],
      imports: [FontAwesomeModule, AlertModule, ButtonsModule, TooltipModule],
      providers: [{ provide: ProfileService, useValue: profileApi }],
    });
    await settle(result.fixture);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    return { ...result, profileApi, searches, user };
  }

  async function settle(fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> }) {
    await vi.advanceTimersByTimeAsync(500);
    fixture.detectChanges();
    // ngModel writes the expanded user's values in a microtask.
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function rows(container: Element): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>('.row.mb-1'));
  }

  function names(container: Element): string[] {
    return rows(container).map((r) => r.querySelector('.col-6 > .text-secondary')?.textContent?.trim() ?? '');
  }

  function row(container: Element, name: string): HTMLElement {
    return rows(container).find((r) => r.querySelector('.col-6 > .text-secondary')?.textContent?.trim() === name) as HTMLElement;
  }

  async function open(container: Element, name: string, user: ReturnType<typeof userEvent.setup>, fixture: Parameters<typeof settle>[0]) {
    await user.click(within(row(container, name)).getByRole('button', { name: 'Expand to view user details and role settings.' }));
    await fixture.whenStable();
    fixture.detectChanges();
    return row(container, name);
  }

  /**
   * Verifies: users are listed newest first with their id and creation date, the scopes load as filters,
   * and each row is colored by role.
   * Interacts with: ProfileService.list, ProfileService.listScopes, real ShortDatePipe and ClipspanComponent.
   * Data: an administrator, an observer service account and a creator.
   */
  it('lists the users newest first, colored by role', async () => {
    const { profileApi, searches, container } = await renderUsers();

    expect(searches[0]).toEqual({ term: '', scope: '', take: 100 });
    expect(profileApi.listScopes).toHaveBeenCalledTimes(1);
    expect(names(container)).toEqual(['grader-bot', 'Cy', 'Ada']);
    expect(within(row(container, 'Ada')).getByText('u-ada')).toBeInTheDocument();
    expect(within(row(container, 'Ada')).getByText(new Date('2026-01-10T00:00:00Z').toLocaleDateString())).toBeInTheDocument();
    expect(row(container, 'Ada')).toHaveClass('pop-success');
    expect(row(container, 'grader-bot')).toHaveClass('pop-pink');
    expect(row(container, 'Cy')).toHaveClass('pop-secondary');
    expect(screen.getByRole('button', { name: 'Filter to users in scope: red' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filter to users in scope: blue' })).toBeInTheDocument();
  });

  /**
   * Verifies: a service account carries a Service Account badge and a regular user does not.
   * Interacts with: the serviceAccountClientId field.
   * Data: grader-bot with a client id; Cy without.
   */
  it('marks service accounts', async () => {
    const { container } = await renderUsers();

    expect(within(row(container, 'grader-bot')).getByText('Service Account')).toBeInTheDocument();
    expect(within(row(container, 'Cy')).queryByText('Service Account')).not.toBeInTheDocument();
  });

  /**
   * Verifies: View opens the user's settings with their values, the role badge and API keys for that user;
   * View again closes them.
   * Interacts with: UserRoleBadgeStub, ApikeysStub, the ngModel fields.
   * Data: Cy, a creator with limits 1/1/60/0.
   */
  it('opens a user to their settings', async () => {
    const { fixture, user, container } = await renderUsers();

    const cy = await open(container, 'Cy', user, fixture);

    expect(within(cy).getByLabelText('Name')).toHaveValue('Cy');
    expect(within(cy).getByLabelText('Workspace Limit')).toHaveValue(1);
    expect(within(cy).getByLabelText('Gamespace Max Duration')).toHaveValue(60);
    expect(within(cy).getByText('Creator')).toHaveClass('active');
    const badge = fixture.debugElement.query(By.directive(UserRoleBadgeStub)).componentInstance as UserRoleBadgeStub;
    expect(badge.user.id).toBe('u-cy');
    const keys = fixture.debugElement.query(By.directive(ApikeysStub)).componentInstance as ApikeysStub;
    expect(keys.id).toBe('u-cy');

    await user.click(within(cy).getByRole('button', { name: 'Expand to view user details and role settings.' }));
    expect(fixture.debugElement.query(By.directive(ApikeysStub))).toBeNull();
  });

  /**
   * Verifies: an administrator with a service account client id gets the warning about service accounts.
   * Interacts with: the role and serviceAccountClientId fields, ngx-bootstrap alert.
   * Data: an administrator service account.
   */
  it('warns about an administrator with a service account', async () => {
    const { fixture, user, container } = await renderUsers(() => [
      apiUser({ id: 'u-svc', name: 'svc', role: 'administrator', appRole: 'administrator', serviceAccountClientId: 'svc-client' }),
    ]);

    const svc = await open(container, 'svc', user, fixture);

    expect(within(svc).getByRole('alert')).toHaveTextContent('configured as an administrator and has a service account client ID');
  });

  /**
   * Verifies: no service account warning shows for an administrator without a client id, nor for an
   * observer service account.
   * Interacts with: the role and serviceAccountClientId fields.
   * Data: Ada (administrator, no client id) and grader-bot (observer with a client id).
   */
  it('does not warn about an administrator without a service account or an observer service account', async () => {
    const { fixture, user, container } = await renderUsers();

    const ada = await open(container, 'Ada', user, fixture);
    expect(within(ada).queryByRole('alert')).not.toBeInTheDocument();

    const bot = await open(container, 'grader-bot', user, fixture);
    expect(within(bot).queryByRole('alert')).not.toBeInTheDocument();
  });

  /**
   * Verifies: choosing a role saves the user with that role and reloads the list.
   * Interacts with: the ngx-bootstrap btnRadio role group, ProfileService.update, ProfileService.list.
   * Data: Cy (creator) made an observer.
   */
  it('saves a new role and reloads', async () => {
    const { fixture, profileApi, user, container } = await renderUsers();
    const cy = await open(container, 'Cy', user, fixture);

    await user.click(within(cy).getByText('Observer'));
    await settle(fixture);

    expect(profileApi.update).toHaveBeenCalledWith(expect.objectContaining({ id: 'u-cy', role: 'observer', appRole: 'observer' }));
    expect(profileApi.list).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: an administrator's own row offers every role, so an admin can change any admin's role,
   * their own included (no gate in the page).
   * Interacts with: the role group.
   * Data: Ada (administrator) opened; Admin and Disabled both offered.
   */
  it('offers every role for an administrator, with no gate', async () => {
    const { fixture, user, container } = await renderUsers();

    const ada = await open(container, 'Ada', user, fixture);

    const roles = Array.from(ada.querySelectorAll('#role-input label')).map((l) => l.textContent?.trim());
    expect(roles).toEqual(['User', 'Builder', 'Creator', 'Observer', 'Admin', 'Disabled']);
    expect(within(ada).getByText('Admin')).toHaveClass('active');
  });

  /**
   * Verifies: hovering a role shows its description, and leaving the group hides it.
   * Interacts with: the role labels' mouseenter and the group's mouseleave.
   * Data: Builder and Disabled hovered.
   */
  it('describes the hovered role', async () => {
    const { fixture, user, container } = await renderUsers();
    const cy = await open(container, 'Cy', user, fixture);

    await user.hover(within(cy).getByText('Builder'));
    expect(within(cy).getByText('Builder — Can connect to bridge-net.')).toBeInTheDocument();

    await user.hover(within(cy).getByText('Disabled'));
    expect(within(cy).getByText('Disabled — No permissions in TopoMojo.')).toBeInTheDocument();
    expect(within(cy).queryByText('Builder — Can connect to bridge-net.')).not.toBeInTheDocument();

    await user.unhover(cy.querySelector('#role-input') as HTMLElement);
    expect(within(cy).queryByText('Disabled — No permissions in TopoMojo.')).not.toBeInTheDocument();
  });

  /**
   * Verifies: editing a setting saves the user when the field changes.
   * Interacts with: the settings fields' change events, ProfileService.update.
   * Data: Cy's gamespace limit set to 3 and scope to "red blue".
   */
  it('saves an edited setting', async () => {
    const { fixture, profileApi, user, container } = await renderUsers();
    const cy = await open(container, 'Cy', user, fixture);

    await user.clear(within(cy).getByLabelText('Gamespace Limit'));
    await user.type(within(cy).getByLabelText('Gamespace Limit'), '3');
    await user.tab();
    expect(profileApi.update).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'u-cy', gamespaceLimit: 3 }));

    await user.type(within(cy).getByLabelText('Scope'), 'red blue');
    await user.tab();
    expect(profileApi.update).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'u-cy', scope: 'red blue' }));
  });

  /**
   * Verifies: create makes a user named after the search term (or NEW-USER), lists it first and opens it.
   * Interacts with: ProfileService.update (create), the 500 ms debounce.
   * Data: no term, then the term "eve".
   */
  it('creates a user from the search term', async () => {
    const { fixture, profileApi, user, container } = await renderUsers();

    await user.click(screen.getByRole('button', { name: 'Create a new user.' }));
    await vi.advanceTimersByTimeAsync(500);
    fixture.detectChanges();
    expect(profileApi.update).toHaveBeenCalledWith({ name: 'NEW-USER' });
    expect(names(container)[0]).toBe('NEW-USER');
    expect(fixture.debugElement.query(By.directive(ApikeysStub)).componentInstance.id).toBe('u-new');

    await user.type(screen.getByRole('searchbox', { name: 'Search users' }), 'eve');
    await user.click(screen.getByRole('button', { name: 'Create a new user.' }));
    await vi.advanceTimersByTimeAsync(500);
    expect(profileApi.update).toHaveBeenLastCalledWith({ name: 'eve' });
  });

  /**
   * Verifies: confirming Delete deletes the user and removes the row.
   * Interacts with: real ConfirmButtonComponent, ProfileService.delete.
   * Data: Cy.
   */
  it('deletes a user once confirmed', async () => {
    const { profileApi, user, container } = await renderUsers();
    const cy = row(container, 'Cy');

    await user.click(within(cy).getByRole('button', { name: 'Delete this user.' }));
    await user.click(within(cy).getByRole('button', { name: 'Confirm' }));

    expect(profileApi.delete).toHaveBeenCalledWith('u-cy');
    expect(names(container)).toEqual(['grader-bot', 'Ada']);
  });

  /**
   * Verifies: typing a term reloads from the first page with it.
   * Interacts with: the search box, ProfileService.list.
   * Data: term "ad".
   */
  it('searches by the typed term', async () => {
    const { fixture, searches, user } = await renderUsers();

    await user.type(screen.getByRole('searchbox', { name: 'Search users' }), 'ad');
    await settle(fixture);

    expect(searches).toHaveLength(2);
    expect(searches[1]).toEqual({ term: 'ad', scope: '', take: 100, skip: 0 });
  });

  /**
   * Verifies: a role filter reloads with that role; clicking it again sends an empty role (current behavior).
   * Interacts with: the role filter buttons, ProfileService.list.
   * Data: the admins filter on, then off.
   */
  it('filters by role and sends an empty role when turned off (current behavior)', async () => {
    const { fixture, searches, user } = await renderUsers();
    const admins = screen.getByRole('button', { name: 'Filter to administrators.' });

    await user.click(admins);
    await settle(fixture);
    expect(searches[1]).toEqual(expect.objectContaining({ filter: ['administrator'], skip: 0 }));

    await user.click(admins);
    await settle(fixture);
    // Current behavior; see the defects list.
    expect(searches[2]).toEqual(expect.objectContaining({ filter: [''] }));
  });

  /**
   * Verifies: each role filter sends its role.
   * Interacts with: the role filter buttons, ProfileService.list.
   * Data: one row per filter button.
   */
  it.each([
    ['Filter to observers.', 'observer'],
    ['Filter to creators.', 'creator'],
    ['Filter to builders.', 'builder'],
  ])('sends the role for "%s"', async (button, role) => {
    const { fixture, searches, user } = await renderUsers();

    await user.click(screen.getByRole('button', { name: button }));
    await settle(fixture);

    expect(searches[1]).toEqual(expect.objectContaining({ filter: [role] }));
  });

  /**
   * Verifies: the service account filter adds isServiceAccount and a second click removes it.
   * Interacts with: the service account filter button, ProfileService.list.
   * Data: the filter on, then off.
   */
  it('filters to service accounts and back', async () => {
    const { fixture, searches, user } = await renderUsers();
    const accounts = screen.getByRole('button', { name: 'Filter to service accounts.' });

    await user.click(accounts);
    await settle(fixture);
    expect(searches[1]).toEqual(expect.objectContaining({ isServiceAccount: true, skip: 0 }));

    await user.click(accounts);
    await settle(fixture);
    expect(searches[2]).not.toHaveProperty('isServiceAccount');
  });

  /**
   * Verifies: a scope filter reloads with that scope and a second click clears it.
   * Interacts with: the scope filter buttons, ProfileService.list.
   * Data: scope "blue" on, then off.
   */
  it('filters by scope and back', async () => {
    const { fixture, searches, user } = await renderUsers();
    const blue = screen.getByRole('button', { name: 'Filter to users in scope: blue' });

    await user.click(blue);
    await settle(fixture);
    expect(searches[1]).toEqual(expect.objectContaining({ scope: 'blue', skip: 0 }));

    await user.click(blue);
    await settle(fixture);
    expect(searches[2]).toEqual(expect.objectContaining({ scope: '' }));
  });

  /**
   * Verifies: the name header sorts A to Z ignoring case, then Z to A; the date header then starts newest first and reverses.
   * Interacts with: the sort headers.
   * Data: Ada, Cy and grader-bot.
   */
  it('sorts by name and by created date', async () => {
    const { user, container } = await renderUsers();
    const byName = screen.getByRole('button', { name: 'Sort by user name.' });

    await user.click(byName);
    expect(names(container)).toEqual(['Ada', 'Cy', 'grader-bot']);
    await user.click(byName);
    expect(names(container)).toEqual(['grader-bot', 'Cy', 'Ada']);

    await user.click(screen.getByRole('button', { name: 'Sort by account creation date.' }));
    expect(names(container)).toEqual(['grader-bot', 'Cy', 'Ada']);
    await user.click(screen.getByRole('button', { name: 'Sort by account creation date.' }));
    expect(names(container)).toEqual(['Ada', 'Cy', 'grader-bot']);
  });

  /**
   * Verifies: the pagers get the page and its count, a pager's changed output loads that page, and the
   * list reloads every minute.
   * Interacts with: PagerStub inputs and changed output, ProfileService.list, the 60 s interval.
   * Data: three users; the bottom pager emits 100.
   */
  it('pages through the list and reloads every minute', async () => {
    const { fixture, profileApi, searches } = await renderUsers();
    const pagers = fixture.debugElement.queryAll(By.directive(PagerStub)).map((d) => d.componentInstance as PagerStub);
    expect(pagers.map((p) => [p.skip, p.take, p.count])).toEqual([[0, 100, 3], [0, 100, 3]]);

    pagers[1].changed.emit(100);
    await settle(fixture);
    expect(searches[1]).toEqual(expect.objectContaining({ skip: 100, take: 100 }));

    await vi.advanceTimersByTimeAsync(60_000);
    expect(profileApi.list).toHaveBeenCalledTimes(3);
  });
});
