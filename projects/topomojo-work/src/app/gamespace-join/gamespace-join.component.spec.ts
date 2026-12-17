// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { screen } from '@testing-library/angular';
import { Observable, of, throwError } from 'rxjs';
import { activatedRouteStub } from '../test-utils/activated-route';
import { ApiStub } from '../test-utils/api-stub';
import { GamespaceService } from '../api/gamespace.service';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { renderComponent } from '../test-utils/render-component';
import { GamespaceJoinComponent } from './gamespace-join.component';

describe('GamespaceJoinComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(GamespaceJoinComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(GamespaceJoinComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  async function renderJoin(createPlayer: (code: string) => Observable<unknown>) {
    const gamespaceApi = { createPlayer: vi.fn(createPlayer) } satisfies ApiStub<GamespaceService>;
    const router = { navigate: vi.fn(() => Promise.resolve(true)) } satisfies Pick<Router, 'navigate'>;
    const route = activatedRouteStub({}, { id: 'gs-1', slug: 'packet-hunt', code: 'J0INC0DE' });
    await renderComponent(GamespaceJoinComponent, {
      providers: [
        { provide: GamespaceService, useValue: gamespaceApi },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: route.route },
      ],
    });
    return { gamespaceApi, router };
  }

  /**
   * Verifies: the invitation code from the URL is redeemed and the player is taken to the gamespace.
   * Interacts with: GamespaceService.createPlayer (stubbed), Router.navigate (stubbed), the route params.
   * Data: route /mojo/gs-1/packet-hunt/J0INC0DE.
   */
  it('redeems the invitation code and opens the gamespace', async () => {
    const { gamespaceApi, router } = await renderJoin(() => of({}));

    expect(screen.getByRole('heading', { name: 'Redeeming invitation' })).toBeInTheDocument();
    expect(gamespaceApi.createPlayer).toHaveBeenCalledExactlyOnceWith('J0INC0DE');
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/mojo', 'gs-1', 'packet-hunt']);
    expect(screen.queryByText('Invalid invitation code.')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a code the API rejects shows "Invalid invitation code." and stays on the page.
   * Interacts with: GamespaceService.createPlayer (fails), Router.navigate (stubbed).
   * Data: createPlayer fails with a 400.
   */
  it('says the code is invalid when redeeming fails', async () => {
    const { router } = await renderJoin(() => throwError(() => new HttpErrorResponse({ status: 400 })));

    expect(screen.getByText('Invalid invitation code.')).toBeInTheDocument();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
