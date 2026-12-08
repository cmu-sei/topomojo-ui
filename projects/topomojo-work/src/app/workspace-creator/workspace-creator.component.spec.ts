// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { Component, Input } from '@angular/core';
import { By } from '@angular/platform-browser';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { Workspace } from '../api/gen/models';
import { WorkspaceService } from '../api/workspace.service';
import { ApiStub } from '../test-utils/api-stub';
import { renderComponent } from '../test-utils/render-component';
import { WorkspaceCreatorComponent } from './workspace-creator.component';

@Component({ selector: 'app-error-div', template: '', standalone: false })
class ErrorDivStubComponent {
  @Input() errors: unknown[] = [];
}

describe('WorkspaceCreatorComponent', () => {
  const created = {
    id: 'ws-new',
    name: 'Workspace Title',
    description: '',
    tags: '',
    author: '',
    audience: '',
    templateScope: '',
    stats: { id: 'ws-new', activeGamespaceCount: 0, launchCount: 0, lastActivity: '' },
  } satisfies Workspace;

  async function renderCreator(create: ApiStub<WorkspaceService>['create']) {
    const api = { create } satisfies ApiStub<WorkspaceService>;
    const router = { navigate: vi.fn(() => Promise.resolve(true)) } satisfies Pick<Router, 'navigate'>;
    const result = await renderComponent(WorkspaceCreatorComponent, {
      imports: [FontAwesomeModule],
      declarations: [ErrorDivStubComponent],
      providers: [
        { provide: WorkspaceService, useValue: api },
        { provide: Router, useValue: router },
      ],
    });
    const errorDiv = result.fixture.debugElement.query(By.directive(ErrorDivStubComponent))
      .componentInstance as ErrorDivStubComponent;
    return { ...result, api, router, errorDiv };
  }

  /**
   * Verifies: New Workspace creates a workspace with the default title and opens its settings.
   * Interacts with: WorkspaceService.create, Router.navigate.
   * Data: create returns workspace ws-new.
   */
  it('creates a titled workspace and opens its settings', async () => {
    const user = userEvent.setup();
    const { api, router, errorDiv } = await renderCreator(vi.fn(() => of(created)));

    await user.click(screen.getByRole('button', { name: 'add new workspace' }));

    expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: 'Workspace Title' });
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['topo', 'ws-new', 'settings']);
    expect(errorDiv.errors).toEqual([]);
  });

  /**
   * Verifies: a refused create (workspace limit reached) passes the error to the error list and does not
   * navigate.
   * Interacts with: WorkspaceService.create (errors), the app-error-div child (stub), Router.navigate.
   * Data: create fails with a WorkspaceLimitReached error.
   */
  it('shows the error when the workspace cannot be created', async () => {
    const user = userEvent.setup();
    const failure = { error: { message: 'WorkspaceLimitReached' } };
    const { router, errorDiv, fixture } = await renderCreator(vi.fn(() => throwError(() => failure)));

    await user.click(screen.getByRole('button', { name: 'add new workspace' }));
    fixture.detectChanges();

    expect(errorDiv.errors).toEqual([failure]);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  /**
   * Verifies: the button is labelled New Workspace with a plus icon.
   * Interacts with: the template, FontAwesome.
   * Data: none.
   */
  it('renders the New Workspace button', async () => {
    await renderCreator(vi.fn(() => of(created)));

    const button = screen.getByRole('button', { name: 'add new workspace' });
    expect(button).toHaveTextContent('New Workspace');
    expect(button.querySelector('svg')).toHaveAttribute('data-icon', 'plus');
  });
});
