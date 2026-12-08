// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, afterEach } from 'vitest';
import { Component, Input } from '@angular/core';
import { MarkdownModule, MARKED_OPTIONS } from 'ngx-markdown';
import { marked } from 'marked';
import { markedOptionsFactory } from '../config.service';
import { renderComponent } from '../test-utils/render-component';

// Challenge markdown (the text written in the challenge editor) is shown to
// players by gamespace-state.component.html:6 and gamespace-quiz.component.html:7,13
// with this binding: no `emoji` attribute, the app's marked options and
// Angular's sanitizer. The host reproduces that binding.
@Component({ template: '<markdown [data]="text"></markdown>', imports: [MarkdownModule] })
class ChallengeTextHost {
  @Input() text = '';
}

describe('challenge markdown', () => {
  afterEach(() => {
    // markedOptionsFactory and ngx-markdown both call marked.use() on the shared marked instance.
    marked.setOptions(marked.getDefaults());
  });

  async function rendered(text: string): Promise<HTMLElement> {
    const { fixture } = await renderComponent(ChallengeTextHost, {
      imports: [MarkdownModule.forRoot({ markedOptions: { provide: MARKED_OPTIONS, useFactory: markedOptionsFactory } })],
      componentInputs: { text },
    });
    await fixture.whenStable();
    return fixture.nativeElement.querySelector('markdown') as HTMLElement;
  }

  /**
   * Verifies: challenge text gets the same renderer as documents (headings, smart quotes, the app's image markup).
   * Interacts with: MarkdownComponent, markedOptionsFactory, DomSanitizer.
   * Data: a heading, a quoted sentence and an image.
   */
  it('renders challenge text with the app markdown options', async () => {
    const html = await rendered('## Task\n\nFind the "flag".\n\n![map](img/map.png)');

    expect(html.innerHTML).toBe(
      '<h2>Task</h2>\n<p>Find the “flag”.</p>\n' +
      '<p></p><div class="text-center"><img class="img-fluid rounded" src="img/map.png" alt="map"></div><p></p>\n',
    );
  });

  /**
   * Verifies: emoji shortnames stay as text in challenge views, which do not enable emoji.
   * Interacts with: MarkdownComponent (no emoji attribute).
   * Data: "Good luck :smile:".
   */
  it('leaves emoji shortnames as text', async () => {
    const html = await rendered('Good luck :smile:');

    expect(html.innerHTML).toBe('<p>Good luck :smile:</p>\n');
  });

  /**
   * Verifies: transform tokens (`##key##`) reach the page as written; the server replaces them at deploy time.
   * Interacts with: MarkdownComponent, markedOptionsFactory.
   * Data: "Connect to ##ip## as `##user##`." (a token in text and in inline code).
   */
  it('keeps transform tokens as written', async () => {
    const html = await rendered('Connect to ##ip## as `##user##`.');

    expect(html.innerHTML).toBe('<p>Connect to ##ip## as <code>##user##</code>.</p>\n');
  });
});
