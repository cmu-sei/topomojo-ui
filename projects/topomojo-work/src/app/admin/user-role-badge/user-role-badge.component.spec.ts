// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect } from 'vitest';
import { screen, waitFor, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { ApiUser } from '../../api/gen/models';
import { renderComponent } from '../../test-utils/render-component';
import { apiUser } from '../../test-utils/signed-in-user';
import { UserRoleBadgeComponent } from './user-role-badge.component';

// The badge opens its explanation through the real ModalService and
// ngx-bootstrap's BsModalService, both root-provided; the modal renders in
// document.body.
describe('UserRoleBadgeComponent', () => {
  async function renderBadge(user: ApiUser) {
    const result = await renderComponent(UserRoleBadgeComponent, { componentInputs: { user } });
    return { ...result, user: userEvent.setup() };
  }

  /**
   * Verifies: a user with no role from the identity provider shows no badge.
   * Interacts with: the user input.
   * Data: no lastIdpAssignedRole.
   */
  it('shows nothing without an identity provider role', async () => {
    const { container } = await renderBadge(apiUser({ appRole: 'creator', role: 'creator' }));

    expect(screen.queryByText('Identity Role:')).not.toBeInTheDocument();
    expect(screen.queryByText('Effective Role:')).not.toBeInTheDocument();
    expect(container.textContent?.trim()).toBe('');
  });

  /**
   * Verifies: when the identity provider role matches the TopoMojo role, both roles show as plain text.
   * Interacts with: the user input, TitleCasePipe.
   * Data: lastIdpAssignedRole and appRole both observer.
   */
  it('shows matching roles as plain text', async () => {
    const { container } = await renderBadge(apiUser({ lastIdpAssignedRole: 'observer', appRole: 'observer', role: 'observer' }));

    expect(container).toHaveTextContent('Identity Role: Observer');
    expect(container).toHaveTextContent('Effective Role: Observer');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  /**
   * Verifies: when the roles differ, the effective role is a button that opens a dialog naming the user and
   * both roles, and the dialog's close button dismisses it.
   * Interacts with: real ModalService and BsModalService, real ModalComponent.
   * Data: TopoMojo role user, identity provider role administrator, effective role administrator.
   */
  it('explains differing roles in a dialog', async () => {
    const { user, container } = await renderBadge(apiUser({
      name: 'Dana', lastIdpAssignedRole: 'administrator', appRole: 'user', role: 'administrator',
    }));
    expect(container).toHaveTextContent('Identity Role: Administrator');

    await user.click(screen.getByRole('button', { name: 'Administrator' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Roles Assigned')).toBeInTheDocument();
    expect(within(dialog).getByText('Dana', { selector: '.modal-subtitle' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('TopoMojo role: User');
    expect(dialog).toHaveTextContent('Identity Provider role: Administrator');
    expect(dialog).toHaveTextContent('Their effective role is currently Administrator');

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  /**
   * Verifies: the effective-role button is a span with no tabindex, so it cannot take keyboard focus (current behavior).
   * Interacts with: the effective-role button.
   * Data: TopoMojo role user, identity provider role administrator.
   */
  it('renders the effective-role button without keyboard focus (current behavior)', async () => {
    await renderBadge(apiUser({ lastIdpAssignedRole: 'administrator', appRole: 'user', role: 'administrator' }));

    const button = screen.getByRole('button', { name: 'Administrator' });
    // Current behavior; see the defects list.
    expect(button.tagName).toBe('SPAN');
    expect(button).not.toHaveAttribute('tabindex');
    button.focus();
    expect(button).not.toHaveFocus();
  });
});
