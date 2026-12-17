// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { renderComponent } from '../../test-utils/render-component';
import { SpinnerComponent } from './spinner.component';

describe('SpinnerComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(SpinnerComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(SpinnerComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the spinner draws its three animated bars.
   * Interacts with: nothing beyond the template.
   * Data: none.
   */
  it('draws three animated bars', async () => {
    const { container } = await renderComponent(SpinnerComponent);

    const bars = container.querySelectorAll('svg > rect');
    expect(bars).toHaveLength(3);
    for (const bar of Array.from(bars)) {
      expect(bar.querySelectorAll('animate')).toHaveLength(3);
    }
  });
});
