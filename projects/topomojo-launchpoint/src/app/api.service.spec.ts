// Copyright 2026 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpClient } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { PlatformLocation } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { getDefaults, marked } from 'marked';
import { MarkdownModule, MarkdownService, MARKED_OPTIONS } from 'ngx-markdown';
import { Observable } from 'rxjs';
import { environment } from '../environments/environment';
import { ApiService, markedOptionsFactory } from './api.service';
import { getDefaultProviders } from './test-utils/default-test-providers';

// The unit-test build uses environment.ts: apiUrl http://localhost:5000/api, mksUrl http://localhost:4201.
const API = 'http://localhost:5000/api';

function locationAt(baseHref: string): PlatformLocation {
  const stub = { getBaseHrefFromDOM: () => baseHref } satisfies Pick<PlatformLocation, 'getBaseHrefFromDOM'>;
  return stub as PlatformLocation;
}

/** A window the service opened; `closed` is settable to simulate the user closing the tab. */
function openedWindow(closed = false) {
  const win = { closed, focus: vi.fn() } satisfies Pick<Window, 'closed' | 'focus'>;
  return win as typeof win & Window;
}

describe('ApiService', () => {
  /**
   * Verifies: a VM console opens in a new tab at the configured console host's /c route, with the VM name and
   * gamespace id as query parameters.
   * Interacts with: window.open (spied).
   * Data: base href /topomojo/lp/, environment.mksUrl http://localhost:4201, VM 'workstation 1'.
   */
  it('opens ConsoleForge through the work UI console route', () => {
    const location = {
      getBaseHrefFromDOM: () => '/topomojo/lp/'
    } as PlatformLocation;
    const service = new ApiService({} as HttpClient, location);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    service.openConsole('workstation 1', 'gamespace-1');

    expect(open).toHaveBeenCalledWith(
      'http://localhost:4201/c?name=workstation+1&sessionId=gamespace-1'
    );
  });

  /**
   * Verifies: with no console host configured, the console opens at the work app's /c route, one level above
   * the launchpoint's base href.
   * Interacts with: window.open (spied), environment.mksUrl (cleared for the test).
   * Data: base href /topomojo/lp/, environment.mksUrl ''.
   */
  it('falls back to the application-relative console route', () => {
    const configuredMksUrl = environment.mksUrl;
    environment.mksUrl = '';

    try {
      const location = {
        getBaseHrefFromDOM: () => '/topomojo/lp/'
      } as PlatformLocation;
      const service = new ApiService({} as HttpClient, location);
      const open = vi.spyOn(window, 'open').mockReturnValue(null);

      service.openConsole('workstation 1', 'gamespace-1');

      expect(open).toHaveBeenCalledWith(
        '/topomojo/c?name=workstation+1&sessionId=gamespace-1'
      );
    } finally {
      environment.mksUrl = configuredMksUrl;
    }
  });

  /**
   * Verifies: a trailing slash on the console host is not doubled.
   * Interacts with: window.open (spied), environment.mksUrl (set for the test).
   * Data: environment.mksUrl 'https://topomojo.example/'.
   */
  it('drops a trailing slash from the console host', () => {
    const configuredMksUrl = environment.mksUrl;
    environment.mksUrl = 'https://topomojo.example/';
    try {
      const service = new ApiService({} as HttpClient, locationAt('/lp/'));
      const open = vi.spyOn(window, 'open').mockReturnValue(null);

      service.openConsole('vm', 'g1');

      expect(open).toHaveBeenCalledWith('https://topomojo.example/c?name=vm&sessionId=g1');
    } finally {
      environment.mksUrl = configuredMksUrl;
    }
  });

  /**
   * Verifies: opening the same console again focuses the tab already open instead of opening another, and a tab
   * the user closed is opened again.
   * Interacts with: window.open (spied, returns fake windows).
   * Data: the same VM opened three times; the first tab is closed before the third.
   */
  it('reuses an open console tab and reopens a closed one', () => {
    const service = new ApiService({} as HttpClient, locationAt('/lp/'));
    const first = openedWindow();
    const second = openedWindow();
    const open = vi.spyOn(window, 'open').mockReturnValueOnce(first).mockReturnValueOnce(second);

    service.openConsole('vm', 'g1');
    service.openConsole('vm', 'g1');
    expect(open).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(1);

    first.closed = true;
    service.openConsole('vm', 'g1');
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenLastCalledWith('http://localhost:4201/c?name=vm&sessionId=g1');
    expect(second.focus).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a different console gets its own tab.
   * Interacts with: window.open (spied).
   * Data: two VMs of one gamespace.
   */
  it('opens one tab per console', () => {
    const service = new ApiService({} as HttpClient, locationAt('/lp/'));
    const open = vi.spyOn(window, 'open').mockImplementation(() => openedWindow());

    service.openConsole('vm-a', 'g1');
    service.openConsole('vm-b', 'g1');

    expect(open.mock.calls.map(([url]) => url)).toEqual([
      'http://localhost:4201/c?name=vm-a&sessionId=g1',
      'http://localhost:4201/c?name=vm-b&sessionId=g1',
    ]);
  });

  describe('HTTP', () => {
    let backend: HttpTestingController;

    function setup(baseHref = '/lp/') {
      TestBed.configureTestingModule({
        providers: getDefaultProviders([ApiService, { provide: PlatformLocation, useValue: locationAt(baseHref) }]),
      });
      backend = TestBed.inject(HttpTestingController);
      return TestBed.inject(ApiService);
    }

    afterEach(() => backend.verify());

    /**
     * Verifies: each endpoint sends its method, URL under the configured API root, and body, and returns the
     * response body.
     * Interacts with: HttpClient over HttpTestingController (with the app's credentials interceptor).
     * Data: gamespace id g1, an enlist model.
     */
    it.each([
      ['launch', (api: ApiService) => api.launch('g1'), 'GET', `${API}/gamespace/g1`, null],
      ['start', (api: ApiService) => api.start('g1'), 'POST', `${API}/gamespace/g1/start`, null],
      ['stop', (api: ApiService) => api.stop('g1'), 'POST', `${API}/gamespace/g1/stop`, null],
      ['complete', (api: ApiService) => api.complete('g1'), 'POST', `${API}/gamespace/g1/complete`, null],
      ['delete', (api: ApiService) => api.delete('g1'), 'DELETE', `${API}/gamespace/g1`, null],
      ['invite', (api: ApiService) => api.invite('g1'), 'POST', `${API}/gamespace/g1/invite`, null],
      ['enlist', (api: ApiService) => api.enlist({ code: 'abc', name: 'Pat' }), 'PUT', `${API}/player/enlist`, { code: 'abc', name: 'Pat' }],
    ] as [string, (api: ApiService) => Observable<unknown>, string, string, unknown][])(
      '%s sends %s',
      (_name, call, method, url, body) => {
        const api = setup();
        const results: unknown[] = [];
        call(api).subscribe((r) => results.push(r));

        const req = backend.expectOne(url);
        expect(req.request.method).toBe(method);
        expect(req.request.body).toEqual(body);
        expect(req.request.withCredentials).toBe(true);
        req.flush({ id: 'response' });
        expect(results).toEqual([{ id: 'response' }]);
      },
    );

    /**
     * Verifies: login posts an empty body with the launch ticket in the Authorization header, so the API sets
     * the session cookie.
     * Interacts with: HttpClient over HttpTestingController.
     * Data: ticket 't-123'.
     */
    it('logs in with the ticket in the Authorization header', () => {
      const api = setup();
      api.login('t-123').subscribe();

      const req = backend.expectOne(`${API}/user/login`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({});
      expect(req.request.headers.get('authorization')).toBe('ticket t-123');
      req.flush(null);
    });

    /**
     * Verifies: with no apiUrl configured, the API root is /api one level above the launchpoint's base href.
     * Interacts with: HttpClient over HttpTestingController, environment.apiUrl (cleared for the test).
     * Data: base href /topomojo/lp/, environment.apiUrl ''.
     */
    it('falls back to the application-relative API root', () => {
      const configuredApiUrl = environment.apiUrl;
      environment.apiUrl = '';
      try {
        const api = setup('/topomojo/lp/');
        api.launch('g1').subscribe();

        backend.expectOne('/topomojo/api/gamespace/g1').flush({});
      } finally {
        environment.apiUrl = configuredApiUrl;
      }
    });
  });

  describe('markedOptionsFactory', () => {
    let markdown: MarkdownService;

    beforeEach(() => {
      TestBed.configureTestingModule({
        imports: [MarkdownModule.forRoot({ markedOptions: { provide: MARKED_OPTIONS, useFactory: markedOptionsFactory } })],
      });
      markdown = TestBed.inject(MarkdownService);
    });

    // The factory and ngx-markdown both configure marked's shared default instance; put it back for later specs.
    afterEach(() => {
      marked.setOptions(getDefaults());
    });

    /** The sanitized HTML as the browser parses it into the page (entities decoded, newlines dropped). */
    async function render(source: string): Promise<string> {
      const container = document.createElement('div');
      container.innerHTML = await markdown.parse(source);
      return container.innerHTML.replace(/\n/g, '');
    }

    /**
     * Verifies: images render centered and responsive, with the markdown alt text (the page splits the paragraph
     * marked wraps around the block).
     * Interacts with: the real MarkdownService, marked, Angular's sanitizer.
     * Data: ![Network map](https://example.com/map.png).
     */
    it('renders images centered and responsive', async () => {
      expect(await render('![Network map](https://example.com/map.png)')).toBe(
        '<p></p><div class="text-center"><img class="img-fluid rounded" src="https://example.com/map.png" alt="Network map"></div><p></p>',
      );
    });

    /**
     * Verifies: block quotes get Bootstrap's blockquote class, around the quote's own paragraphs (the page splits
     * the outer paragraph the renderer adds).
     * Interacts with: the real MarkdownService, marked, Angular's sanitizer.
     * Data: > Read the brief first.
     */
    it('renders block quotes with the blockquote class', async () => {
      expect(await render('> Read the brief first.')).toBe(
        '<blockquote class="blockquote"><p></p><p>Read the brief first.</p><p></p></blockquote>',
      );
    });

    /**
     * Verifies: tables get Bootstrap's striped table classes, and cells show their raw text: inline markdown in a
     * cell is not rendered (current behavior).
     * Interacts with: the real MarkdownService, marked, Angular's sanitizer (which drops the alignment styles).
     * Data: a two-column table with a right-aligned column and **bold** in a cell.
     */
    it('renders tables striped with raw cell text (current behavior)', async () => {
      const html = await render('| Host | Port |\n| --- | ---: |\n| **web** | 80 |');

      expect(html).toBe(
        '<table class="table table-striped"><thead><tr><th>Host</th><th>Port</th></tr></thead>' +
          // Current behavior; see the defects list.
          '<tbody><tr><td>**web**</td><td>80</td></tr></tbody></table>',
      );
    });

    /**
     * Verifies: smartypants turns straight quotes and double dashes into typographic ones; headings and code render
     * as marked's defaults.
     * Interacts with: the real MarkdownService, marked with marked-smartypants, Angular's sanitizer.
     * Data: a heading, a quoted sentence with an apostrophe and an en dash, and inline code.
     */
    it('applies smartypants and the default heading and code rendering', async () => {
      const html = await render('# Lab 1\n\n"Don\'t" stop -- run `ls -la`');

      expect(html).toBe('<h1>Lab 1</h1><p>“Don’t” stop – run <code>ls -la</code></p>');
    });
  });
});
