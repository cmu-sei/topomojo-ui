// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { Component, Input } from '@angular/core';
import { By } from '@angular/platform-browser';
import { screen } from '@testing-library/angular';
import { Workspace } from '../api/gen/models';
import { renderComponent } from '../test-utils/render-component';
import { FilesEditorComponent } from './files-editor.component';

@Component({ selector: 'app-iso-manager', template: '', standalone: false })
class IsoManagerStubComponent {
  @Input() guid = '';
  @Input() canDelete = false;
  @Input() showWorkspaceContext = false;
}

describe('FilesEditorComponent', () => {
  const workspace = {
    id: 'ws-1',
    name: 'Web Exploits Lab',
    description: '',
    tags: '',
    author: '',
    audience: '',
    templateScope: '',
    stats: { id: 'ws-1', activeGamespaceCount: 0, launchCount: 0, lastActivity: '' },
  } satisfies Workspace;

  async function renderFilesEditor(summary: Workspace = workspace) {
    const result = await renderComponent(FilesEditorComponent, {
      declarations: [IsoManagerStubComponent],
      componentInputs: { summary },
    });
    const manager = result.fixture.debugElement.query(By.directive(IsoManagerStubComponent))
      .componentInstance as IsoManagerStubComponent;
    return { ...result, manager };
  }

  /**
   * Verifies: the workspace's ISO manager gets the workspace id, delete enabled, and no cross-workspace
   * context (a workspace member manages only this workspace's files).
   * Interacts with: the app-iso-manager child (stub).
   * Data: workspace ws-1.
   */
  it('passes the workspace id and delete permission to the ISO manager', async () => {
    const { manager } = await renderFilesEditor();

    expect(manager.guid).toBe('ws-1');
    expect(manager.canDelete).toBe(true);
    expect(manager.showWorkspaceContext).toBe(false);
  });

  /**
   * Verifies: a new workspace input reaches the ISO manager.
   * Interacts with: the app-iso-manager child (stub), fixture.componentRef.setInput.
   * Data: workspace ws-1, then ws-2.
   */
  it('passes a changed workspace id to the ISO manager', async () => {
    const { fixture, manager } = await renderFilesEditor();

    fixture.componentRef.setInput('summary', { ...workspace, id: 'ws-2' });
    fixture.detectChanges();

    expect(manager.guid).toBe('ws-2');
  });

  /**
   * Verifies: the upload guidance and the large-file note are shown.
   * Interacts with: the template only.
   * Data: workspace ws-1.
   */
  it('explains uploads and the large-file processing delay', async () => {
    await renderFilesEditor();

    expect(screen.getByText(/TopoMojo will wrap the file in an ISO after uploading/)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Note: Large files (>1GB) may take additional time to process after upload completes.',
    );
  });
});
