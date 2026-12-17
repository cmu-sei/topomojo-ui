// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { Component } from '@angular/core';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { renderComponent } from '../../test-utils/render-component';
import { ConfirmButtonComponent } from './confirm-button.component';

describe('ConfirmButtonComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(ConfirmButtonComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(ConfirmButtonComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  // A host with an empty template, given its real one through overrideTemplate, to project the label. It is
  // declared beside ConfirmButtonComponent, so the override compiles in that module's scope.
  @Component({ template: '', standalone: false })
  class ConfirmHost {
    disabled = false;
    confirm = vi.fn<(value: boolean) => void>();
  }

  async function renderConfirm(disabled = false) {
    const result = await renderComponent(ConfirmHost, {
      declarations: [ConfirmHost, ConfirmButtonComponent],
      imports: [FontAwesomeModule],
      configureTestBed: (tb) => tb.overrideTemplate(ConfirmHost,
        '<app-confirm-button btnClass="btn btn-danger" [disabled]="disabled" (confirm)="confirm($event)">Delete</app-confirm-button>'),
      componentProperties: { disabled },
    });
    const host = result.fixture.componentInstance;
    return { ...result, host, user: userEvent.setup() };
  }

  /**
   * Verifies: the button shows its projected label with the given class, and no Confirm or Cancel until clicked.
   * Interacts with: the btnClass input, ng-content.
   * Data: label "Delete", btnClass "btn btn-danger".
   */
  it('shows the projected label with the given class', async () => {
    await renderConfirm();

    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button).toHaveClass('btn', 'btn-danger');
    expect(button).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: clicking the button swaps it for Confirm and Cancel (the button is disabled, which the
   * component's styles hide); Confirm emits true once and restores the button.
   * Interacts with: the confirm output.
   * Data: label "Delete".
   */
  it('asks for confirmation and emits true on Confirm', async () => {
    const { host, user } = await renderConfirm();

    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByText('Delete').closest('button')).toBeDisabled();
    expect(host.confirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(host.confirm).toHaveBeenCalledExactlyOnceWith(true);
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: Cancel restores the button without emitting.
   * Interacts with: the confirm output.
   * Data: label "Delete".
   */
  it('emits nothing on Cancel', async () => {
    const { host, user } = await renderConfirm();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(host.confirm).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: the disabled input disables the button (which the component's styles hide).
   * Interacts with: the disabled input.
   * Data: disabled true.
   */
  it('disables the button when disabled is set', async () => {
    await renderConfirm(true);

    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByText('Delete').closest('button')).toBeDisabled();
  });

  /**
   * Verifies: a button disabled while its confirmation is open stays disabled after Cancel.
   * Interacts with: the disabled input (set by the host mid-confirmation), the Cancel button.
   * Data: label "Delete"; disabled goes from false to true after the first click.
   */
  it('stays disabled after Cancel when disabled is set during confirmation', async () => {
    const { fixture, host, user } = await renderConfirm();
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    host.disabled = true;
    fixture.detectChanges();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.getByText('Delete').closest('button')).toBeDisabled();
  });
});
