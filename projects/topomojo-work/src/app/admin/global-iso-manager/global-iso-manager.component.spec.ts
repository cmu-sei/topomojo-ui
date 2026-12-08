// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect } from 'vitest';
import { Component, Input } from '@angular/core';
import { By } from '@angular/platform-browser';
import { screen } from '@testing-library/angular';
import { renderComponent } from '../../test-utils/render-component';
import { GlobalIsoManagerComponent } from './global-iso-manager.component';

@Component({ selector: 'app-iso-manager', template: '', standalone: false })
class IsoManagerStub {
  @Input() guid = '';
  @Input() canDelete = false;
  @Input() showWorkspaceContext = false;
}

describe('GlobalIsoManagerComponent', () => {
  async function renderGlobalFiles() {
    return renderComponent(GlobalIsoManagerComponent, { declarations: [IsoManagerStub] });
  }

  /**
   * Verifies: the page explains the global file library and the large-upload delay.
   * Interacts with: the template only.
   * Data: none.
   */
  it('explains the global file library', async () => {
    await renderGlobalFiles();

    expect(screen.getByRole('heading', { name: 'Global Files' })).toBeInTheDocument();
    expect(screen.getByText(/available across all workspaces/)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Large files (>1GB) may take additional time to process');
  });

  /**
   * Verifies: the ISO manager opens on the global workspace, may delete files and shows each file's workspace.
   * Interacts with: IsoManagerStub's guid, canDelete and showWorkspaceContext inputs.
   * Data: GLOBAL_WORKSPACE_ID.
   */
  it('manages the global workspace files with delete and workspace context', async () => {
    const { fixture } = await renderGlobalFiles();

    const manager = fixture.debugElement.query(By.directive(IsoManagerStub)).componentInstance as IsoManagerStub;
    expect(manager.guid).toBe('00000000-0000-0000-0000-000000000000');
    expect(manager.canDelete).toBe(true);
    expect(manager.showWorkspaceContext).toBe(true);
  });
});
