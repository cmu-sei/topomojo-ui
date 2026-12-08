// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { screen } from '@testing-library/angular';
import { renderComponent } from '../test-utils/render-component';
import { PageNotFoundComponent } from './page-not-found.component';

describe('PageNotFoundComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(PageNotFoundComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(PageNotFoundComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the catch-all route tells the user the page was not found.
   * Interacts with: nothing beyond the template.
   * Data: none.
   */
  it('tells the user the page was not found', async () => {
    const { container } = await renderComponent(PageNotFoundComponent);

    expect(screen.getByText('page-not-found!')).toBeInTheDocument();
    expect(container).toHaveTextContent(/^\s*page-not-found!\s*$/);
  });
});
