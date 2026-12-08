// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, describe, expect, it } from 'vitest';
import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { screen, waitFor, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { BsModalService } from 'ngx-bootstrap/modal';
import { renderComponent } from '../test-utils/render-component';
import { ModalService } from './modal.service';

// A page that opens a template through the service, as user-role-badge and iso-selector do.
@Component({
  template: `
    <button type="button" (click)="modal.openTemplate(roles)">Show roles</button>
    <button type="button" (click)="modal.dismiss()">Dismiss from page</button>
    <ng-template #roles>
      <p>Roles assigned: Creator</p>
      <button type="button" (click)="modal.dismiss()">Done</button>
    </ng-template>
  `,
})
class ModalHost {
  readonly modal = inject(ModalService);
}

describe('ModalService', () => {
  afterEach(async () => {
    // A modal left open would sit over the next spec's page (Vitest runs with isolate: false): close it and
    // wait for ngx-bootstrap's fade-out to remove it before TestBed tears down.
    if (screen.queryByRole('dialog')) {
      TestBed.inject(BsModalService).hide();
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
    expect(document.body).not.toHaveClass('modal-open');
  });

  /**
   * Verifies: openTemplate shows the template in a centered Bootstrap modal dialog.
   * Interacts with: the real BsModalService, a host template.
   * Data: a template with the roles text.
   */
  it('opens the template in a centered modal', async () => {
    const user = userEvent.setup();
    await renderComponent(ModalHost);

    await user.click(screen.getByRole('button', { name: 'Show roles' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Roles assigned: Creator')).toBeInTheDocument();
    expect(dialog.querySelector('.modal-dialog')).toHaveClass('modal-dialog-centered');
  });

  /**
   * Verifies: dismiss closes the modal the service opened.
   * Interacts with: the real BsModalService (hide and its fade-out), a host template.
   * Data: the roles modal open; its Done button calls dismiss().
   */
  it('closes the open modal on dismiss', async () => {
    const user = userEvent.setup();
    await renderComponent(ModalHost);
    await user.click(screen.getByRole('button', { name: 'Show roles' }));
    const dialog = await screen.findByRole('dialog');

    await user.click(within(dialog).getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Roles assigned: Creator')).not.toBeInTheDocument();
  });

  /**
   * Verifies: dismiss with no modal open does nothing, and the service can open again afterwards.
   * Interacts with: the real BsModalService, a host template.
   * Data: dismiss before opening; then open, dismiss, dismiss again, open.
   */
  it('ignores a dismiss with nothing open', async () => {
    const user = userEvent.setup();
    await renderComponent(ModalHost);

    await user.click(screen.getByRole('button', { name: 'Dismiss from page' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show roles' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    TestBed.inject(ModalService).dismiss();

    await user.click(screen.getByRole('button', { name: 'Show roles' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Roles assigned: Creator');
  });
});
