// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { renderComponent } from '../../test-utils/render-component';
import { ClipboardService } from '../../clipboard.service';
import { ClipspanComponent } from './clipspan.component';

// A host with an empty template, given its real one through overrideTemplate, to project content. It is
// declared beside ClipspanComponent, so the override compiles in that module's scope.
@Component({ template: '', standalone: false })
class ClipspanHost {}

describe('ClipspanComponent', () => {
  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(ClipspanComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(ClipspanComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  describe('in a host', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    async function renderClipspan() {
      const clipboard = { copyToClipboard: vi.fn() } satisfies Pick<ClipboardService, 'copyToClipboard'>;
      const result = await renderComponent(ClipspanHost, {
        declarations: [ClipspanHost, ClipspanComponent],
        imports: [FontAwesomeModule],
        providers: [{ provide: ClipboardService, useValue: clipboard }],
        configureTestBed: (tb) => tb.overrideTemplate(ClipspanHost, '<app-clipspan>a1b2c3d4</app-clipspan>'),
      });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const icon = () => result.container.querySelector('app-clipspan > span:last-child') as HTMLElement;
      return { ...result, clipboard, user, icon };
    }

    /**
     * Verifies: the projected text shows, with the copy icon hidden until the pointer is over the text.
     * Interacts with: the mouseenter/mouseleave handlers.
     * Data: the text "a1b2c3d4".
     */
    it('shows the copy icon only while hovering', async () => {
      const { user, icon } = await renderClipspan();

      expect(screen.getByText('a1b2c3d4')).toBeInTheDocument();
      expect(icon()).toHaveStyle({ visibility: 'hidden' });
      expect(icon().querySelector('[data-icon="clipboard"]')).toBeInTheDocument();

      await user.hover(screen.getByText('a1b2c3d4'));
      expect(icon()).toHaveStyle({ visibility: 'visible' });

      await user.unhover(screen.getByText('a1b2c3d4'));
      expect(icon()).toHaveStyle({ visibility: 'hidden' });
    });

    /**
     * Verifies: clicking the text copies it (the text itself needs a browser: jsdom has no innerText), and the icon shows a green check for 4 s, then the copy icon again.
     * Interacts with: ClipboardService.copyToClipboard (stubbed).
     * Data: the text "a1b2c3d4".
     */
    it('copies the text on click and confirms it for four seconds', async () => {
      const { user, icon, clipboard, fixture } = await renderClipspan();

      await user.click(screen.getByText('a1b2c3d4'));
      await user.unhover(screen.getByText('a1b2c3d4'));

      // The component copies the span's innerText, which jsdom does not implement (it reads undefined),
      // so only the call itself is visible here.
      expect(clipboard.copyToClipboard).toHaveBeenCalledTimes(1);
      expect(icon()).toHaveClass('text-success');
      expect(icon()).toHaveStyle({ visibility: 'visible' });
      expect(icon().querySelector('[data-icon="clipboard-check"]')).toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(4000);
      fixture.detectChanges();

      expect(icon()).not.toHaveClass('text-success');
      expect(icon()).toHaveStyle({ visibility: 'hidden' });
      expect(icon().querySelector('[data-icon="clipboard"]')).toBeInTheDocument();
    });
  });
});
