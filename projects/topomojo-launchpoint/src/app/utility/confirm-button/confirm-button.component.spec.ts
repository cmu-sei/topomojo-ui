// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { renderComponent } from '../../test-utils/render-component';
import { ConfirmButtonComponent } from './confirm-button.component';

// The launchpoint's own confirm button (End Session), not work's.
async function renderConfirmButton(inputs: Partial<Pick<ConfirmButtonComponent, 'btnClass' | 'disabled'>> = {}) {
  const confirm = vi.fn();
  const result = await renderComponent<ConfirmButtonComponent>(ConfirmButtonComponent, {
    imports: [FontAwesomeModule],
    componentInputs: inputs,
    on: { confirm },
  });
  return { ...result, confirm };
}

describe('ConfirmButtonComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers and shows only its projected button.
   * Interacts with: getDefaultProviders (placeholders only).
   * Data: default inputs.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderConfirmButton();

    expect(fixture.componentInstance).toBeInstanceOf(ConfirmButtonComponent);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: clicking the button shows Confirm and Cancel and disables the first button while the choice is open.
   * Interacts with: userEvent.
   * Data: default inputs.
   */
  it('asks for confirmation when clicked', async () => {
    const user = userEvent.setup();
    await renderConfirmButton();
    const [main] = screen.getAllByRole('button');

    await user.click(main);

    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(main).toBeDisabled();
  });

  /**
   * Verifies: Confirm emits `confirm` with true once and closes the choice, re-enabling the first button.
   * Interacts with: userEvent, the confirm output.
   * Data: default inputs.
   */
  it('emits confirm and closes when Confirm is clicked', async () => {
    const user = userEvent.setup();
    const { confirm } = await renderConfirmButton();
    const [main] = screen.getAllByRole('button');

    await user.click(main);
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    expect(main).toBeEnabled();
  });

  /**
   * Verifies: Cancel closes the choice without emitting.
   * Interacts with: userEvent, the confirm output.
   * Data: default inputs.
   */
  it('closes without emitting when Cancel is clicked', async () => {
    const user = userEvent.setup();
    const { confirm } = await renderConfirmButton();
    const [main] = screen.getAllByRole('button');

    await user.click(main);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(main).toBeEnabled();
  });

  /**
   * Verifies: the disabled input disables the first button, so the choice cannot be opened.
   * Interacts with: the disabled input.
   * Data: disabled true, and the default false.
   */
  it.each([
    [true, true],
    [false, false],
  ])('disables the button when disabled is %s', async (disabled, expected) => {
    await renderConfirmButton({ disabled });

    const [main] = screen.getAllByRole('button');
    expect((main as HTMLButtonElement).disabled).toBe(expected);
  });

  /**
   * Verifies: btnClass styles the first button and both choice buttons.
   * Interacts with: the btnClass input, userEvent.
   * Data: btnClass 'btn btn-danger'.
   */
  it('applies btnClass to every button', async () => {
    const user = userEvent.setup();
    await renderConfirmButton({ btnClass: 'btn btn-danger' });

    await user.click(screen.getAllByRole('button')[0]);

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(3);
    buttons.forEach((b) => expect(b).toHaveClass('btn', 'btn-danger'));
  });

  /**
   * Verifies: a button disabled while its confirmation is open stays disabled after Cancel.
   * Interacts with: the disabled input (set mid-confirmation), userEvent.
   * Data: disabled goes from false to true after the first click.
   */
  it('stays disabled after Cancel when disabled is set during confirmation', async () => {
    const user = userEvent.setup();
    const { fixture } = await renderConfirmButton();
    const [main] = screen.getAllByRole('button');
    await user.click(main);

    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(main).toBeDisabled();
  });
});
