// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/angular';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { WorkspaceService } from '../api/workspace.service';
import { WorkspaceSummary } from '../api/gen/models';
import { ApiStub } from '../test-utils/api-stub';
import { activatedRouteStub } from '../test-utils/activated-route';
import { renderComponent } from '../test-utils/render-component';
import { EnlistComponent } from './enlist.component';

describe('EnlistComponent', () => {
  const summary: WorkspaceSummary = {
    id: 'ws-1',
    name: 'Web Exploits Lab',
    slug: 'web-exploits-lab',
    description: '',
    author: '',
    audience: '',
    whenCreated: '2026-01-01T00:00:00Z',
    lastActivity: '2026-01-02T00:00:00Z',
  };

  async function renderEnlist(enlist: ApiStub<WorkspaceService>['enlist']) {
    const api = { enlist } satisfies ApiStub<WorkspaceService>;
    const router = { navigate: vi.fn(() => Promise.resolve(true)) } satisfies Pick<Router, 'navigate'>;
    const route = activatedRouteStub({}, { code: 'invite-code-1' });
    const result = await renderComponent(EnlistComponent, {
      providers: [
        { provide: WorkspaceService, useValue: api },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: route.route },
      ],
    });
    return { ...result, api, router, route };
  }

  /**
   * Verifies: the invitation code from the route is redeemed and the user is taken to the joined
   * workspace's settings, with no error message.
   * Interacts with: WorkspaceService.enlist, Router.navigate, ActivatedRoute.params.
   * Data: route param code 'invite-code-1'; enlist returns workspace ws-1.
   */
  it('redeems the route code and opens the workspace settings', async () => {
    const { api, router } = await renderEnlist(vi.fn(() => of(summary)));

    expect(api.enlist).toHaveBeenCalledExactlyOnceWith('invite-code-1');
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/topo', 'ws-1', 'settings']);
    expect(screen.getByRole('heading', { name: 'Redeeming invitation' })).toBeInTheDocument();
    expect(screen.queryByText('Invalid invitation code.')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a rejected invitation code shows the invalid-code message and does not navigate.
   * Interacts with: WorkspaceService.enlist (errors), Router.navigate.
   * Data: enlist fails with a 400.
   */
  it('shows the invalid-code message when the code is rejected', async () => {
    const { router } = await renderEnlist(vi.fn(() => throwError(() => new Error('400'))));

    expect(screen.getByText('Invalid invitation code.')).toBeInTheDocument();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a new code on the same route is redeemed too (the component follows route params).
   * Interacts with: WorkspaceService.enlist, Router.navigate, ActivatedRoute.params.
   * Data: the code param changes from 'invite-code-1' to 'invite-code-2'.
   */
  it('redeems a new code when the route param changes', async () => {
    const { api, router, route } = await renderEnlist(vi.fn(() => of(summary)));

    route.setParams({ code: 'invite-code-2' });

    expect(api.enlist).toHaveBeenNthCalledWith(2, 'invite-code-2');
    expect(router.navigate).toHaveBeenCalledTimes(2);
  });
});
