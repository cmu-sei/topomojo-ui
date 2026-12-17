// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { Component, Input } from '@angular/core';
import { By } from '@angular/platform-browser';
import { screen } from '@testing-library/angular';
import { renderComponent } from '../../test-utils/render-component';
import { ObserveComponent } from './observe.component';

@Component({ selector: 'app-gamespace-browser', template: '', standalone: false })
class GamespaceBrowserStub {
  @Input() fullAdminView = true;
}

describe('ObserveComponent', () => {
  /**
   * Verifies: the Observe page (for observers, behind ObserverGuard) titles itself and opens the gamespace
   * browser without full admin view, so its delete and select controls stay hidden.
   * Interacts with: GamespaceBrowserStub's fullAdminView input.
   * Data: none.
   */
  it('opens the gamespace browser without full admin view', async () => {
    const { fixture } = await renderComponent(ObserveComponent, { declarations: [GamespaceBrowserStub] });

    expect(screen.getByRole('heading', { name: 'Observe Dashboard' })).toBeInTheDocument();
    const browser = fixture.debugElement.query(By.directive(GamespaceBrowserStub)).componentInstance as GamespaceBrowserStub;
    expect(browser.fullAdminView).toBe(false);
  });
});
