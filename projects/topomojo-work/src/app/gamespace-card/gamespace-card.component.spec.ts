// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { Component, CUSTOM_ELEMENTS_SCHEMA, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { renderComponent } from '../test-utils/render-component';
import { Gamespace, TimeWindow } from '../api/gen/models';
import { CountdownPipe } from '../utility/countdown.pipe';
import { GamespaceCardComponent } from './gamespace-card.component';

@Component({ template: '' })
class MojoPage {}

const NOW = new Date('2026-12-08T12:00:00Z');

function gamespace(overrides: Partial<Gamespace> = {}): Gamespace {
  const start = new Date(NOW.valueOf() - 600_000);
  const end = new Date(NOW.valueOf() + 90 * 60_000);
  return {
    id: 'gs-1',
    managerId: 'user-1',
    managerName: 'Test User',
    audience: '',
    name: 'Packet Hunt',
    slug: 'packet-hunt',
    whenCreated: start,
    startTime: start,
    endTime: new Date('0001-01-01T00:00:00Z'),
    expirationTime: end,
    isActive: true,
    checked: false,
    session: new TimeWindow(start, end),
    gameOver: false,
    ...overrides,
  };
}

describe('GamespaceCardComponent', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: the gamespace input the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(GamespaceCardComponent, {
      componentInputs: { gamespace: gamespace() },
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(GamespaceCardComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  async function renderCard(inputs: { gamespace?: Gamespace; isFavorite?: boolean; canFavorite?: boolean } = {}) {
    const favoriteToggle = vi.fn<() => void>();
    const result = await renderComponent(GamespaceCardComponent, {
      declarations: [CountdownPipe],
      imports: [CommonModule, FontAwesomeModule],
      componentInputs: { gamespace: gamespace(), ...inputs },
      on: { favoriteToggle },
    });
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: 'mojo/:id/:slug', component: MojoPage }]);
    const card = result.container.querySelector('.card') as HTMLElement;
    return { ...result, router, card, favoriteToggle, user: userEvent.setup() };
  }

  /**
   * Verifies: the card shows the gamespace name, with no favorite button and its link hidden until hovered;
   * hovering shows the favorite button and a Continue link for a started gamespace.
   * Interacts with: the card's hover handlers, routerLink.
   * Data: a started gamespace, not a favorite.
   */
  it('shows the favorite button and Continue link while hovered', async () => {
    const { user, card } = await renderCard();

    expect(screen.getByText('Packet Hunt')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Favorite gamespace' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continue' })).not.toBeInTheDocument();

    await user.hover(card.querySelector('.card-body')!);

    expect(screen.getByRole('button', { name: 'Favorite gamespace' })).toHaveAttribute('title', 'Favorite');
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/mojo/gs-1/packet-hunt');
    expect(card.querySelector('.card-body')).toHaveClass('pop-info');
  });

  /**
   * Verifies: a gamespace that has not started offers Preview instead of Continue.
   * Interacts with: routerLink.
   * Data: a gamespace with no start time.
   */
  it('offers Preview for a gamespace that has not started', async () => {
    const { user, card } = await renderCard({ gamespace: gamespace({ startTime: undefined as unknown as Date }) });

    await user.hover(card.querySelector('.card-body')!);

    expect(screen.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/mojo/gs-1/packet-hunt');
    expect(screen.queryByRole('link', { name: 'Continue' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: a favorite shows its Unfavorite button without hovering; clicking it emits favoriteToggle and
   * does not open the gamespace.
   * Interacts with: the favoriteToggle output, the real Router.
   * Data: isFavorite true.
   */
  it('toggles a favorite without opening the gamespace', async () => {
    const { user, router, favoriteToggle } = await renderCard({ isFavorite: true });

    const button = screen.getByRole('button', { name: 'Unfavorite gamespace' });
    expect(button).toHaveAttribute('title', 'Unfavorite');
    await user.click(button);

    expect(favoriteToggle).toHaveBeenCalledTimes(1);
    expect(router.url).toBe('/');
  });

  /**
   * Verifies: with canFavorite off there is no favorite button, even for a favorite that is hovered.
   * Interacts with: the canFavorite input.
   * Data: canFavorite false, isFavorite true.
   */
  it('hides the favorite button when favoriting is not allowed', async () => {
    const { user, card } = await renderCard({ canFavorite: false, isFavorite: true });

    await user.hover(card.querySelector('.card-body')!);

    expect(screen.queryByRole('button', { name: /favorite gamespace/i })).not.toBeInTheDocument();
  });

  /**
   * Verifies: clicking the card, or pressing Enter on it, opens the gamespace; another key does nothing.
   * Interacts with: the real Router.
   * Data: gamespace gs-1 with slug packet-hunt.
   */
  it('opens the gamespace on click or Enter', async () => {
    const { user, router, card, fixture } = await renderCard();

    card.focus();
    await user.keyboard('{Space}');
    await fixture.whenStable();
    expect(router.url).toBe('/');

    await user.keyboard('{Enter}');
    await fixture.whenStable();
    expect(router.url).toBe('/mojo/gs-1/packet-hunt');

    await TestBed.inject(NgZone).run(() => router.navigateByUrl('/'));
    await user.click(screen.getByText('Packet Hunt'));
    await fixture.whenStable();
    expect(router.url).toBe('/mojo/gs-1/packet-hunt');
  });

  /**
   * Verifies: on the gamespace's own page the card is highlighted, shows its link and favorite button, and
   * clicking it does not navigate again.
   * Interacts with: routerLinkActive over the real Router.
   * Data: the router is at /mojo/gs-1/packet-hunt.
   */
  it('marks the card active on its gamespace page and does not navigate again', async () => {
    const { router, card, fixture, user } = await renderCard();
    await TestBed.inject(NgZone).run(() => router.navigateByUrl('/mojo/gs-1/packet-hunt'));
    fixture.detectChanges();
    const navigate = vi.spyOn(router, 'navigate');

    expect(card).toHaveClass('pop-success');
    expect(screen.getByRole('link', { name: 'Continue' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorite gamespace' })).toBeInTheDocument();

    await user.click(screen.getByText('Packet Hunt'));
    card.focus();
    await user.keyboard('{Enter}');

    expect(navigate).not.toHaveBeenCalled();
  });

  /**
   * Verifies: the card counts down to the gamespace's expiration each second, and after it expires keeps
   * showing the last second it counted (current behavior).
   * Interacts with: the 1 s interval, CountdownPipe, Vitest fake timers and clock.
   * Data: the gamespace expires 90 minutes after now.
   */
  it('counts down to expiration and then keeps the last second (current behavior)', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(NOW);
    const { fixture } = await renderCard();
    expect(screen.queryByText(/expires in/)).not.toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(1000);
    fixture.detectChanges();
    expect(screen.getByText(/expires in/)).toHaveTextContent('— expires in: 1h');

    await vi.advanceTimersByTimeAsync(60 * 60_000);
    fixture.detectChanges();
    expect(screen.getByText(/expires in/)).toHaveTextContent('— expires in: 29m');

    await vi.advanceTimersByTimeAsync(30 * 60_000);
    fixture.detectChanges();
    // Current behavior; see the defects list.
    expect(screen.getByText(/expires in/)).toHaveTextContent('— expires in: 1s');
  });
});
