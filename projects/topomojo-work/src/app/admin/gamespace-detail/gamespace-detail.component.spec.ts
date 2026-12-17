// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { Component, Input } from '@angular/core';
import { By } from '@angular/platform-browser';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { Gamespace } from '../../api/gen/models';
import { renderComponent } from '../../test-utils/render-component';
import { GamespaceDetailComponent } from './gamespace-detail.component';

@Component({ selector: 'app-gamespace-interact', template: '', standalone: false })
class GamespaceInteractStub {
  @Input() id = '';
}

const detail = { id: 'gs-1', title: 'Pivot', variants: [{ index: 0 }] };

describe('GamespaceDetailComponent', () => {
  async function renderDetail() {
    const result = await renderComponent(GamespaceDetailComponent, {
      declarations: [GamespaceInteractStub],
      imports: [FontAwesomeModule, TooltipModule],
      componentInputs: { detail, gamespace: { id: 'gs-1' } as Gamespace },
    });
    return { ...result, user: userEvent.setup() };
  }

  /**
   * Verifies: the detail view opens on its default (empty) panel, with neither the JSON nor the dispatcher.
   * Interacts with: the detail and gamespace inputs.
   * Data: a challenge detail object and gamespace gs-1.
   */
  it('opens on the detail panel without JSON or dispatcher', async () => {
    const { fixture, container } = await renderDetail();

    expect(screen.getByRole('button', { name: 'Show gamespace detail view.' })).toBeInTheDocument();
    expect(container.querySelector('pre')).not.toBeInTheDocument();
    expect(fixture.debugElement.query(By.directive(GamespaceInteractStub))).toBeNull();
  });

  /**
   * Verifies: Json shows the detail input as formatted JSON.
   * Interacts with: the Json button, Angular's json pipe.
   * Data: a challenge detail object.
   */
  it('shows the detail as JSON', async () => {
    const { user, container } = await renderDetail();

    await user.click(screen.getByRole('button', { name: 'Show gamespace data in JSON format.' }));

    expect(container.querySelector('pre')?.textContent).toBe(JSON.stringify(detail, null, 2));
  });

  /**
   * Verifies: Dispatcher opens the command dispatcher for this gamespace, and Detail closes it again.
   * Interacts with: GamespaceInteractStub's id input.
   * Data: gamespace gs-1.
   */
  it('opens the dispatcher for the gamespace and returns to the detail panel', async () => {
    const { fixture, user, container } = await renderDetail();

    await user.click(screen.getByRole('button', { name: 'Show dispatcher for sending commands to gamespace VMs.' }));

    const interact = fixture.debugElement.query(By.directive(GamespaceInteractStub)).componentInstance as GamespaceInteractStub;
    expect(interact.id).toBe('gs-1');
    expect(container.querySelector('pre')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show gamespace detail view.' }));
    expect(fixture.debugElement.query(By.directive(GamespaceInteractStub))).toBeNull();
  });
});
