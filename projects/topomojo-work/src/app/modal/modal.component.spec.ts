// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { Component } from '@angular/core';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { renderComponent } from '../test-utils/render-component';
import { ModalComponent } from './modal.component';

// Projects body content as user-role-badge does.
@Component({
  imports: [ModalComponent],
  template: `<app-modal title="Roles Assigned" subtitle="Ann" (closed)="closed()"><p>Creator, Builder</p></app-modal>`,
})
class ProjectingHost {
  closed = vi.fn();
}

describe('ModalComponent', () => {
  async function renderModal(inputs: { title: string; subtitle?: string }) {
    const closed = vi.fn();
    const result = await renderComponent(ModalComponent, {
      inputs,
      on: { closed },
    });
    return { ...result, closed };
  }

  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: the required title input.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(ModalComponent, { inputs: { title: 'Roles Assigned' } });

    expect(fixture.componentInstance).toBeInstanceOf(ModalComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the header shows the title, and the subtitle above it when one is given.
   * Interacts with: the title and subtitle inputs.
   * Data: title Roles Assigned, subtitle Ann.
   */
  it('shows the title and subtitle', async () => {
    const { container } = await renderModal({ title: 'Roles Assigned', subtitle: 'Ann' });

    const title = container.querySelector('.modal-title')!;
    expect(title).toHaveTextContent(/^\s*Ann\s*Roles Assigned\s*$/);
    expect(container.querySelector('.modal-subtitle')).toHaveTextContent('Ann');
  });

  /**
   * Verifies: without a subtitle only the title is shown.
   * Interacts with: the title input.
   * Data: title Roles Assigned, no subtitle.
   */
  it('omits the subtitle when none is given', async () => {
    const { container } = await renderModal({ title: 'Roles Assigned' });

    expect(container.querySelector('.modal-subtitle')).toBeNull();
    expect(container.querySelector('.modal-title')).toHaveTextContent(/^\s*Roles Assigned\s*$/);
  });

  /**
   * Verifies: the Close button emits closed.
   * Interacts with: the closed output.
   * Data: one click on Close.
   */
  it('emits closed from the Close button', async () => {
    const user = userEvent.setup();
    const { closed } = await renderModal({ title: 'Roles Assigned' });

    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(closed).toHaveBeenCalledTimes(1);
  });

  /**
   * Verifies: content placed inside app-modal renders in the modal body, and the host's (closed) handler runs.
   * Interacts with: content projection, the closed output bound in a host template.
   * Data: a host projecting a paragraph, with title, subtitle and a closed handler.
   */
  it('projects its content into the body', async () => {
    const user = userEvent.setup();
    const { container, fixture } = await renderComponent(ProjectingHost);

    expect(container.querySelector('.modal-body')).toHaveTextContent('Creator, Builder');
    expect(container.querySelector('.modal-header')).toHaveTextContent('Roles Assigned');

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(fixture.componentInstance.closed).toHaveBeenCalledTimes(1);
  });
});
