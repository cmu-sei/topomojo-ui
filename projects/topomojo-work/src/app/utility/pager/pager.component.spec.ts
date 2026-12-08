// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { renderComponent } from '../../test-utils/render-component';
import { PagerComponent } from './pager.component';

describe('PagerComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(PagerComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(PagerComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  async function renderPager(inputs: { skip: number; take: number; count: number }) {
    const changed = vi.fn<(skip: number) => void>();
    const result = await renderComponent(PagerComponent, { componentInputs: inputs, on: { changed } });
    return { ...result, changed, user: userEvent.setup() };
  }

  /**
   * Verifies: the pager shows the range on the page, with prev and next enabled in the middle of a list.
   * Interacts with: the skip/take/count inputs.
   * Data: skip 20, take 10, count 10.
   */
  it('shows the range of a middle page with both directions enabled', async () => {
    await renderPager({ skip: 20, take: 10, count: 10 });

    expect(screen.getByText('21 - 30')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'prev page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'next page' })).toBeEnabled();
  });

  /**
   * Verifies: next emits the next page's skip; prev emits the previous one, never below 0.
   * Interacts with: the changed output.
   * Data: skip 5, take 10, count 10 (prev clamps to 0).
   */
  it('emits the next and previous skip, clamping prev at zero', async () => {
    const { changed, user } = await renderPager({ skip: 5, take: 10, count: 10 });

    await user.click(screen.getByRole('button', { name: 'next page' }));
    await user.click(screen.getByRole('button', { name: 'prev page' }));

    expect(changed.mock.calls).toEqual([[15], [0]]);
  });

  /**
   * Verifies: prev is disabled on the first page, and next is disabled on a short last page.
   * Interacts with: the skip/take/count inputs.
   * Data: skip 0, take 10, count 10; then skip 10, take 10, count 4.
   */
  it.each([
    { skip: 0, take: 10, count: 10, range: '1 - 10', prev: false, next: true },
    { skip: 10, take: 10, count: 4, range: '11 - 14', prev: true, next: false },
  ])('enables prev=$prev and next=$next for skip $skip, count $count', async ({ skip, take, count, range, prev, next }) => {
    await renderPager({ skip, take, count });

    expect(screen.getByText(range)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'prev page' }).hasAttribute('disabled')).toBe(!prev);
    expect(screen.getByRole('button', { name: 'next page' }).hasAttribute('disabled')).toBe(!next);
  });

  /**
   * Verifies: a single short page (skip + count below take) shows no pager.
   * Interacts with: the skip/take/count inputs.
   * Data: skip 0, take 10, count 3.
   */
  it('hides the pager when everything fits on the first page', async () => {
    await renderPager({ skip: 0, take: 10, count: 3 });

    expect(screen.queryByRole('button', { name: 'prev page' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'next page' })).not.toBeInTheDocument();
  });
});
