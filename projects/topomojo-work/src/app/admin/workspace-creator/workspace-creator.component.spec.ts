// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of } from 'rxjs';
import { NewWorkspace, Workspace } from '../../api/gen/models';
import { WorkspaceService } from '../../api/workspace.service';
import { ApiStub } from '../../test-utils/api-stub';
import { renderComponent } from '../../test-utils/render-component';
import { WorkspaceCreatorComponent } from './workspace-creator.component';

describe('WorkspaceCreatorComponent', () => {
  async function renderCreator() {
    let next = 0;
    const workspaceApi = {
      create: vi.fn((model: NewWorkspace) => of({ id: `ws-${++next}`, name: model.name } as Workspace)),
    } satisfies ApiStub<WorkspaceService>;
    const result = await renderComponent(WorkspaceCreatorComponent, {
      providers: [{ provide: WorkspaceService, useValue: workspaceApi }],
    });
    // ngModel writes its initial values in a microtask.
    await result.fixture.whenStable();
    result.fixture.detectChanges();
    return { ...result, workspaceApi, user: userEvent.setup() };
  }

  const nameField = () => screen.getByLabelText('Name');
  const countField = () => screen.getByRole('spinbutton', { name: 'Create' });
  const createButton = () => screen.getByRole('button', { name: 'Create' });

  async function setCount(user: ReturnType<typeof userEvent.setup>, value: string) {
    await user.clear(countField());
    await user.type(countField(), value);
  }

  /**
   * Verifies: with a count of 1, Create sends the form's settings once with the name as typed and lists a
   * link to the new workspace.
   * Interacts with: the form fields, WorkspaceService.create, the real router link.
   * Data: name "lab", template limit 3, audience "red"; count 1.
   */
  it('creates one workspace and links to it', async () => {
    const { workspaceApi, user } = await renderCreator();
    expect(countField()).toHaveValue(1);

    await user.type(nameField(), 'lab');
    await user.type(screen.getByLabelText('Template Limit'), '3');
    await user.type(screen.getByLabelText('Audience'), 'red');
    await user.click(createButton());

    expect(workspaceApi.create).toHaveBeenCalledTimes(1);
    expect(workspaceApi.create).toHaveBeenCalledWith({ name: 'lab', templateLimit: 3, audience: 'red' });
    expect(screen.getByRole('link', { name: 'lab' })).toHaveAttribute('href', '/topo/ws-1');
  });

  /**
   * Verifies: with a count above 1, Create sends one request per workspace, in order, with the index appended
   * to the name, and lists a link to each.
   * Interacts with: the count field, WorkspaceService.create (one call at a time through concatMap).
   * Data: name "lab"; count 3.
   */
  it('creates several workspaces with numbered names', async () => {
    const { workspaceApi, user } = await renderCreator();

    await user.type(nameField(), 'lab');
    await setCount(user, '3');
    await user.click(createButton());

    expect(workspaceApi.create.mock.calls.map(([m]) => m.name)).toEqual(['lab 1', 'lab 2', 'lab 3']);
    expect(screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['lab 1', '/topo/ws-1'],
      ['lab 2', '/topo/ws-2'],
      ['lab 3', '/topo/ws-3'],
    ]);
  });

  /**
   * Verifies: each Create adds to the list of workspaces made so far.
   * Interacts with: the Create button twice, WorkspaceService.create.
   * Data: "alpha" then "beta"; count 1.
   */
  it('keeps the workspaces from earlier creates in the list', async () => {
    const { user } = await renderCreator();

    await user.type(nameField(), 'alpha');
    await user.click(createButton());
    await user.clear(nameField());
    await user.type(nameField(), 'beta');
    await user.click(createButton());

    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['alpha', 'beta']);
  });

  /**
   * Verifies: a count below 1 creates nothing and lists nothing.
   * Interacts with: the count field, WorkspaceService.create.
   * Data: count 0.
   */
  it('creates nothing for a count of 0', async () => {
    const { workspaceApi, user } = await renderCreator();

    await user.type(nameField(), 'lab');
    await setCount(user, '0');
    await user.click(createButton());

    expect(workspaceApi.create).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  /**
   * Verifies: with no name and a count above 1, each new workspace is named "undefined" plus its index
   * (current behavior).
   * Interacts with: the count field, WorkspaceService.create.
   * Data: name left empty; count 2.
   */
  it('names workspaces "undefined 1" and "undefined 2" when the name is empty (current behavior)', async () => {
    const { workspaceApi, user } = await renderCreator();

    await setCount(user, '2');
    await user.click(createButton());

    // Current behavior; see the defects list.
    expect(workspaceApi.create.mock.calls.map(([m]) => m.name)).toEqual(['undefined 1', 'undefined 2']);
  });

  /**
   * Verifies: the Name and Template Scope fields share the id "input-scope", so both labels name the Name
   * field and the Template Scope field has no label (current behavior).
   * Interacts with: the form labels.
   * Data: none.
   */
  it('labels the Name field as Template Scope too (current behavior)', async () => {
    const { container } = await renderCreator();
    const fields = container.querySelectorAll('#input-scope');

    // Current behavior; see the defects list.
    expect(fields).toHaveLength(2);
    expect(screen.getAllByLabelText('Template Scope')).toEqual([fields[0]]);
    expect(nameField()).toBe(fields[0]);
    expect(fields[0]).toHaveAccessibleName('Name Template Scope');
    expect(fields[1]).not.toHaveAccessibleName();
  });
});
