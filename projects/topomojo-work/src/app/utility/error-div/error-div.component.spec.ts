// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { AlertModule } from 'ngx-bootstrap/alert';
import { CamelspacePipe } from '../camelspace.pipe';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { renderComponent } from '../../test-utils/render-component';
import { ErrorDivComponent } from './error-div.component';

describe('ErrorDivComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(ErrorDivComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(ErrorDivComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  function alertTexts(): string[] {
    return screen.queryAllByRole('alert').map(a =>
      a.textContent!.replace(a.querySelector('button')?.textContent ?? '', '').trim());
  }

  async function renderErrors(errors: unknown[]) {
    return renderComponent(ErrorDivComponent, {
      declarations: [CamelspacePipe],
      imports: [AlertModule],
      componentInputs: { errors },
    });
  }

  /**
   * Verifies: each error shows as a dismissible danger alert, with an API error's message, else the error's
   * message, else the value itself with camelCase words spaced.
   * Interacts with: ngx-bootstrap alert, CamelspacePipe.
   * Data: an HTTP error whose body has a message, an Error, and the string "WorkspaceNotFound".
   */
  it('shows each error as a dismissible alert with its best message', async () => {
    const apiError = new HttpErrorResponse({ status: 400, error: { message: 'Invalid workspace name.' } });
    await renderErrors([apiError, new Error('Network down'), 'WorkspaceNotFound']);

    expect(alertTexts()).toEqual(['Invalid workspace name.', 'Network down', 'Workspace Not Found']);
    for (const alert of screen.getAllByRole('alert')) {
      expect(alert).toHaveClass('alert-danger');
    }
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(3);
  });

  /**
   * Verifies: closing an alert removes that error from the errors array the parent passed in.
   * Interacts with: the alert's Close button.
   * Data: two errors; the first is closed.
   */
  it('removes a closed error from the given list', async () => {
    const errors = [new Error('First'), new Error('Second')];
    await renderErrors(errors);

    await userEvent.setup().click(screen.getAllByRole('button', { name: 'Close' })[0]);

    expect(alertTexts()).toEqual(['Second']);
    expect(errors.map(e => e.message)).toEqual(['Second']);
  });

  /**
   * Verifies: an empty list renders no alert.
   * Interacts with: nothing beyond the template.
   * Data: errors [].
   */
  it('renders nothing for no errors', async () => {
    await renderErrors([]);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
