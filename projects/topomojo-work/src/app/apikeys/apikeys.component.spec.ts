// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/angular';
import { renderComponent } from '../test-utils/render-component';
import { ApikeysComponent } from './apikeys.component';

describe('ApikeysComponent', () => {
  /**
   * Verifies: the user-level API keys component renders only its placeholder paragraph (it has no inputs,
   * services or controls; the admin user browser uses the admin module's component of the same selector).
   * Interacts with: nothing (no injected services).
   * Data: none.
   */
  it('renders its placeholder text and no controls', async () => {
    const { container } = await renderComponent(ApikeysComponent);

    expect(screen.getByText('apikeys works!')).toBeInTheDocument();
    expect(container.querySelectorAll('button, input, a')).toHaveLength(0);
  });
});
