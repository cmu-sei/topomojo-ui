// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { By } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { screen } from '@testing-library/angular';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { activatedRouteStub } from '../test-utils/activated-route';
import { ClipspanComponent } from '../utility/clipspan/clipspan.component';
import { SpinnerComponent } from '../utility/spinner/spinner.component';
import { renderComponent } from '../test-utils/render-component';
import { GamespacePreviewComponent } from './gamespace-preview.component';

@Component({ selector: 'app-presence-bar', template: '', standalone: false })
class PresenceBarStub {}

describe('GamespacePreviewComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(GamespacePreviewComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(GamespacePreviewComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  describe('with route params', () => {
    beforeEach(() => {
      // Date too: debounceTime measures the idle time with Date.now().
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    async function renderPreview(params: { id: string; slug?: string }) {
      const route = activatedRouteStub({}, params);
      const result = await renderComponent(GamespacePreviewComponent, {
        declarations: [PresenceBarStub, ClipspanComponent, SpinnerComponent],
        imports: [CommonModule, FontAwesomeModule],
        providers: [{ provide: ActivatedRoute, useValue: route.route }],
      });
      return { ...result, route };
    }

    /**
     * Verifies: the preview shows a spinner for the first half second, then the section from the URL as its
     * title, the presence bar, and the first eight characters of the gamespace id as the support code.
     * Interacts with: the route params (debounced 500 ms), the presence bar stub, the real ClipspanComponent.
     * Data: route id a1b2c3d4-e5f6-7890, slug "Intro".
     */
    it('shows the section title and support code after loading', async () => {
      const { container, fixture } = await renderPreview({ id: 'a1b2c3d4-e5f6-7890', slug: 'Intro' });

      expect(container.querySelector('app-spinner')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(500);
      fixture.detectChanges();

      expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 1, name: 'Intro' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 4, name: 'Under development' })).toBeInTheDocument();
      expect(screen.getByText('Support Code:')).toBeInTheDocument();
      expect(screen.getByText('a1b2c3d4')).toBeInTheDocument();
      expect(fixture.debugElement.query(By.directive(PresenceBarStub))).not.toBeNull();
    });

    /**
     * Verifies: without a section in the URL the title is "Preview".
     * Interacts with: the route params.
     * Data: route id only.
     */
    it('titles the page Preview without a section', async () => {
      const { fixture } = await renderPreview({ id: 'a1b2c3d4-e5f6-7890' });

      await vi.advanceTimersByTimeAsync(500);
      fixture.detectChanges();

      expect(screen.getByRole('heading', { level: 1, name: 'Preview' })).toBeInTheDocument();
    });

    /**
     * Verifies: a new section of the same gamespace updates the title at once, with no reload of the gamespace.
     * Interacts with: the route params (debounced, distinct by id).
     * Data: slug "Intro", then slug "Part 2" with the same id.
     */
    it('follows a section change within the same gamespace', async () => {
      const { fixture, route } = await renderPreview({ id: 'a1b2c3d4-e5f6-7890', slug: 'Intro' });
      await vi.advanceTimersByTimeAsync(500);
      fixture.detectChanges();

      route.setParams({ id: 'a1b2c3d4-e5f6-7890', slug: 'Part 2' });
      fixture.detectChanges();

      expect(screen.getByRole('heading', { level: 1, name: 'Part 2' })).toBeInTheDocument();
    });
  });
});
