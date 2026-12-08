// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Router } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { WorkspaceSummary } from '../api/gen/models';
import { ConfigService, Settings } from '../config.service';
import { renderComponent } from '../test-utils/render-component';
import { WorkspaceCardComponent } from './workspace-card.component';

@Component({ template: '' })
class RoutedStubComponent {}

describe('WorkspaceCardComponent', () => {
  const workspace: WorkspaceSummary = {
    id: 'ws-1',
    name: 'Web Exploits Lab',
    slug: 'web-exploits-lab',
    description: 'Intro web lab',
    author: 'Ada',
    audience: 'everyone',
    whenCreated: '2026-01-01T00:00:00Z',
    lastActivity: '2026-01-02T00:00:00Z',
  };

  async function renderCard(
    options: { isFavorite?: boolean; enableUpload?: boolean; initialRoute?: string } = {},
  ) {
    const { isFavorite = false, enableUpload = true, initialRoute = '' } = options;
    // The card reads only enable_upload; oidc is required by the Settings type.
    const settings: Settings = { oidc: {} as Settings['oidc'], enable_upload: enableUpload };
    const config = { settings } satisfies Pick<ConfigService, 'settings'>;
    const favoriteToggle = vi.fn<() => void>();
    const result = await renderComponent(WorkspaceCardComponent, {
      imports: [FontAwesomeModule],
      providers: [{ provide: ConfigService, useValue: config }],
      routes: [{ path: 'topo/:id/:section', component: RoutedStubComponent }],
      initialRoute,
      componentInputs: { workspace, isFavorite },
      on: { favoriteToggle },
    });
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    const card = result.container.querySelector('.card') as HTMLElement;
    const body = card.querySelector('.card-body') as HTMLElement;
    return { ...result, favoriteToggle, navigate, card, body };
  }

  /**
   * Verifies: the card shows the workspace name and keeps its section links hidden until hovered, then
   * shows links to each workspace section.
   * Interacts with: the card-body mouseenter/mouseleave handlers, routerLink.
   * Data: workspace ws-1, upload enabled.
   */
  it('shows the section links while hovered', async () => {
    const { body } = await renderCard();

    expect(screen.getByText('Web Exploits Lab')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();

    await userEvent.hover(body);

    const links = within(body).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Settings', '/topo/ws-1/settings'],
      ['Templates', '/topo/ws-1/templates'],
      ['Document', '/topo/ws-1/document'],
      ['Challenge', '/topo/ws-1/challenge'],
      ['Files', '/topo/ws-1/files'],
      ['Play', '/topo/ws-1/play'],
    ]);
    expect(body).toHaveClass('pop-info');

    await userEvent.unhover(body);
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
    expect(body).not.toHaveClass('pop-info');
  });

  /**
   * Verifies: the Files link is left out when uploads are disabled in the settings.
   * Interacts with: ConfigService.settings.enable_upload.
   * Data: enable_upload false; the card hovered.
   */
  it('hides the Files link when uploads are disabled', async () => {
    const { body } = await renderCard({ enableUpload: false });

    await userEvent.hover(body);

    expect(within(body).getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    expect(within(body).queryByRole('link', { name: 'Files' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: a favorite workspace always shows its filled star button, labelled Unfavorite.
   * Interacts with: the isFavorite input, FontAwesome.
   * Data: isFavorite true; not hovered.
   */
  it('shows the unfavorite button for a favorite workspace', async () => {
    await renderCard({ isFavorite: true });

    const button = screen.getByRole('button', { name: 'Unfavorite workspace' });
    expect(button).toHaveAttribute('title', 'Unfavorite');
    const icon = button.querySelector('fa-icon')!;
    expect(icon).toHaveClass('favorite-on');
    expect(icon.querySelector('svg')).toHaveAttribute('data-prefix', 'fas');
  });

  /**
   * Verifies: a workspace that is not a favorite shows no star until hovered, then an outline star
   * labelled Favorite.
   * Interacts with: the isFavorite input, the hover handlers.
   * Data: isFavorite false.
   */
  it('shows the favorite button only on hover for other workspaces', async () => {
    const { body } = await renderCard({ isFavorite: false });

    expect(screen.queryByRole('button', { name: /favorite workspace/i })).not.toBeInTheDocument();

    await userEvent.hover(body);

    const button = screen.getByRole('button', { name: 'Favorite workspace' });
    expect(button).toHaveAttribute('title', 'Favorite');
    const icon = button.querySelector('fa-icon')!;
    expect(icon).toHaveClass('favorite-off');
    expect(icon.querySelector('svg')).toHaveAttribute('data-prefix', 'far');
  });

  /**
   * Verifies: the star button emits favoriteToggle and does not also open the workspace.
   * Interacts with: the favoriteToggle output, Router.navigate (spy).
   * Data: isFavorite true.
   */
  it('emits favoriteToggle from the star without opening the workspace', async () => {
    const user = userEvent.setup();
    const { favoriteToggle, navigate } = await renderCard({ isFavorite: true });

    await user.click(screen.getByRole('button', { name: 'Unfavorite workspace' }));

    expect(favoriteToggle).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  /**
   * Verifies: clicking the card opens the workspace settings.
   * Interacts with: Router.navigate (spy on the real router).
   * Data: workspace ws-1, no active route.
   */
  it('opens the workspace settings when the card is clicked', async () => {
    const user = userEvent.setup();
    const { navigate } = await renderCard();

    await user.click(screen.getByText('Web Exploits Lab'));

    expect(navigate).toHaveBeenCalledExactlyOnceWith(['topo', 'ws-1', 'settings']);
  });

  /**
   * Verifies: Enter on the focused card opens the workspace settings, and other keys do nothing.
   * Interacts with: the card keydown handler, Router.navigate (spy).
   * Data: a Space keydown, then an Enter keydown.
   */
  it('opens the workspace settings on Enter', async () => {
    const { navigate, card } = await renderCard();

    fireEvent.keyDown(card, { code: 'Space' });
    expect(navigate).not.toHaveBeenCalled();

    const notCancelled = fireEvent.keyDown(card, { code: 'Enter' });
    expect(notCancelled).toBe(false);
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['topo', 'ws-1', 'settings']);
  });

  /**
   * Verifies: on one of the workspace's own routes the card is highlighted, shows its links and star
   * without hovering, and neither a click nor Enter navigates again.
   * Interacts with: routerLinkActive over the real router, Router.navigate (spy).
   * Data: the current URL is /topo/ws-1/templates; isFavorite false.
   */
  it('stays put when the workspace is already open', async () => {
    const user = userEvent.setup();
    const { navigate, card, body, fixture } = await renderCard({ initialRoute: '/topo/ws-1/templates' });
    // routerLinkActive sets isActive after the first check; the template reads it on the next one.
    fixture.detectChanges();

    expect(card).toHaveClass('pop-success');
    expect(within(body).getByRole('link', { name: 'Templates' })).toHaveClass('text-primary');
    expect(within(body).getByRole('link', { name: 'Settings' })).not.toHaveClass('text-primary');
    expect(screen.getByRole('button', { name: 'Favorite workspace' })).toBeInTheDocument();

    await user.click(screen.getByText('Web Exploits Lab'));
    const notCancelled = fireEvent.keyDown(card, { code: 'Enter' });

    expect(notCancelled).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });
});
