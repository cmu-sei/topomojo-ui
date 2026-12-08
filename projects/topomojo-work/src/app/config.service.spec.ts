// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { provideRouter } from '@angular/router';
import { ConfigService, Settings } from './config.service';
import { environment } from '../environments/environment';

describe('ConfigService', () => {
  let config: ConfigService;
  let http: HttpTestingController;

  function setup(): void {
    config = TestBed.inject(ConfigService);
    http = TestBed.inject(HttpTestingController);
  }

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('settings', () => {
    beforeEach(() => setup());

    /**
     * Verifies: settings$ stays silent until load() merges settings.json, then emits the merged settings once.
     * Interacts with: HttpTestingController (assets/settings.json).
     * Data: settings.json carries an oidc authority.
     */
    it('emits settings only once they are loaded', () => {
      const seen: Settings[] = [];
      config.settings$.subscribe((s) => seen.push(s));
      expect(seen.length).toBe(0);

      config.load().subscribe();
      http.expectOne('assets/settings.json').flush({ oidc: { authority: 'https://loaded.spec/realms/x' } });

      expect(seen.length).toBe(1);
      expect(seen[0].oidc.authority).toBe('https://loaded.spec/realms/x');
    });

    /**
     * Verifies: a subscriber that arrives after load() still gets the loaded settings.
     * Interacts with: HttpTestingController (assets/settings.json).
     * Data: settings.json carries an oidc authority; the subscription starts after the flush.
     */
    it('replays the loaded settings to a later subscriber', () => {
      config.load().subscribe();
      http.expectOne('assets/settings.json').flush({ oidc: { authority: 'https://loaded.spec/realms/x' } });

      const seen: Settings[] = [];
      config.settings$.subscribe((s) => seen.push(s));

      expect(seen.length).toBe(1);
      expect(seen[0].oidc.authority).toBe('https://loaded.spec/realms/x');
    });

    /**
     * Verifies: load() overlays settings.json on the build-time settings, and its oidc block replaces the
     * build-time oidc block whole (current behavior).
     * Interacts with: HttpTestingController (assets/settings.json), the environment's build-time settings.
     * Data: settings.json sets appname, brandColor and two oidc keys; the rest come from the environment.
     */
    it('replaces the build-time oidc block with the one in settings.json (current behavior)', () => {
      const seen: Settings[] = [];
      config.settings$.subscribe((s) => seen.push(s));

      config.load().subscribe();
      http.expectOne('assets/settings.json').flush({
        appname: 'Loaded Mojo',
        brandColor: '#123456',
        oidc: { authority: 'https://idp.spec/realms/x', client_id: 'loaded-client' },
      });

      expect(seen).toHaveLength(1);
      expect(config.settings).toBe(seen[0]);
      expect(seen[0].appname).toBe('Loaded Mojo');
      expect(seen[0].brandColor).toBe('#123456');
      expect(seen[0].apphost).toBe(environment.settings.apphost);
      expect(seen[0].enable_upload).toBe(true);
      // Current behavior; see the defects list.
      expect(seen[0].oidc).toEqual({ authority: 'https://idp.spec/realms/x', client_id: 'loaded-client' });
    });

    /**
     * Verifies: a failed settings.json request still emits, with the build-time settings unchanged.
     * Interacts with: HttpTestingController (assets/settings.json answers 404).
     * Data: no settings.json.
     */
    it('falls back to the build-time settings when settings.json fails to load', () => {
      const seen: Settings[] = [];
      config.settings$.subscribe((s) => seen.push(s));
      const results: unknown[] = [];

      config.load().subscribe((r) => results.push(r));
      http.expectOne('assets/settings.json').flush('missing', { status: 404, statusText: 'Not Found' });

      expect(results).toEqual([{}]);
      expect(seen).toHaveLength(1);
      expect(seen[0].appname).toBe(environment.settings.appname);
      expect(seen[0].oidc).toEqual(environment.settings.oidc);
    });

    /**
     * Verifies: apphost is the normalized setting plus a trailing slash, or '' (relative) when unset.
     * Interacts with: the real Location's normalize().
     * Data: apphost with a trailing slash, then no apphost.
     */
    it('reports apphost with one trailing slash, or empty when it is not set', () => {
      config.load().subscribe();
      http.expectOne('assets/settings.json').flush({ apphost: 'https://mojo.spec/', oidc: {} });
      expect(config.apphost).toBe('https://mojo.spec/');

      config.settings.apphost = '';
      expect(config.apphost).toBe('');
    });

    /**
     * Verifies: externalUrl builds an absolute URL on the page's own protocol and host.
     * Interacts with: the real Location's prepareExternalUrl(), jsdom's window.location.
     * Data: the path /c?f=1.
     */
    it('builds an absolute external URL on the current host', () => {
      expect(config.externalUrl('/c?f=1')).toBe(`${window.location.protocol}//${window.location.host}/c?f=1`);
    });

    /**
     * Verifies: currentPath reports the router location's path.
     * Interacts with: the real Location (go()).
     * Data: the location moved to /topo/ws1/settings.
     */
    it('reports the current path from the location', () => {
      TestBed.inject(Location).go('/topo/ws1/settings');

      expect(config.currentPath).toBe('/topo/ws1/settings');
    });
  });

  describe('tabs', () => {
    beforeEach(() => setup());

    /**
     * Verifies: openConsole opens /c with the console request as query parameters in a new window.
     * Interacts with: the real Router's createUrlTree, the real Location, window.open (spied).
     * Data: a console request for vm1 in workspace ws1.
     */
    it('opens a console request as a /c tab', () => {
      const open = vi.spyOn(window, 'open').mockImplementation(() => ({ closed: false, focus: vi.fn() }) as unknown as Window);

      config.openConsole({ name: 'vm1', sessionId: 'ws1' });

      expect(open.mock.calls).toEqual([['/c?name=vm1&sessionId=ws1']]);
    });

    /**
     * Verifies: showTab focuses the window it already opened for a URL, and opens a new one once that is closed.
     * Interacts with: window.open (spied, returns fake windows).
     * Data: the same URL shown three times; the first window closes before the third.
     */
    it('reuses the open tab for a URL and reopens it once it is closed', () => {
      const first = { closed: false, focus: vi.fn() };
      const second = { closed: false, focus: vi.fn() };
      const open = vi
        .spyOn(window, 'open')
        .mockReturnValueOnce(first as unknown as Window)
        .mockReturnValueOnce(second as unknown as Window);

      config.showTab('/c?name=vm1');
      config.showTab('/c?name=vm1');
      expect(open).toHaveBeenCalledTimes(1);
      expect(first.focus).toHaveBeenCalledTimes(1);

      first.closed = true;
      config.showTab('/c?name=vm1');

      expect(open.mock.calls).toEqual([['/c?name=vm1'], ['/c?name=vm1']]);
      expect(second.focus).not.toHaveBeenCalled();
      expect(config.tabs).toEqual([{ url: '/c?name=vm1', window: second }]);
    });

    /**
     * Verifies: a different URL gets its own tab, and a blocked popup (window.open returns null) is retried next time.
     * Interacts with: window.open (spied: null, then a fake window).
     * Data: two URLs; the first open of /a is blocked.
     */
    it('keeps one tab per URL and retries a blocked popup', () => {
      const tabA = { closed: false, focus: vi.fn() };
      const tabB = { closed: false, focus: vi.fn() };
      const open = vi
        .spyOn(window, 'open')
        .mockReturnValueOnce(null)
        .mockReturnValueOnce(tabB as unknown as Window)
        .mockReturnValueOnce(tabA as unknown as Window);

      config.showTab('/a');
      config.showTab('/b');
      config.showTab('/a');

      expect(open.mock.calls).toEqual([['/a'], ['/b'], ['/a']]);
      expect(config.tabs).toEqual([
        { url: '/a', window: tabA },
        { url: '/b', window: tabB },
      ]);
    });
  });

  describe('local settings', () => {
    // The key ConfigService reads local settings from at startup.
    const readKey = 'topomojo';

    /**
     * Verifies: local settings are written under a key for this host and base href.
     * Interacts with: localStorage, the real Location's prepareExternalUrl().
     * Data: one update to browseMode.
     */
    it('writes local settings under a key for this host and base href', () => {
      setup();
      const writeKey = `topomojo__${window.location.host}${TestBed.inject(Location).prepareExternalUrl('')}`;

      config.updateLocal({ browseMode: 'all' });

      expect(config.storageKey).toBe(writeKey);
      expect(JSON.parse(localStorage.getItem(writeKey)!)).toEqual({ browseMode: 'all' });
    });

    /**
     * Verifies: at startup the service reads local settings from the plain 'topomojo' key, not the per-host key
     * it writes to, so settings saved in an earlier visit are not restored (current behavior).
     * Interacts with: localStorage.
     * Data: different values under the per-host key and the plain key.
     */
    it('reads local settings at startup from the plain topomojo key (current behavior)', () => {
      localStorage.setItem(`topomojo__${window.location.host}`, JSON.stringify({ browseMode: 'saved' }));
      localStorage.setItem(readKey, JSON.stringify({ browseMode: 'all', last: '/topo/ws1' }));

      setup();

      // Current behavior; see the defects list.
      expect(config.local).toEqual({ browseMode: 'all', last: '/topo/ws1' });
    });

    /**
     * Verifies: an unreadable stored value starts from empty local settings.
     * Interacts with: localStorage.
     * Data: an invalid JSON value under the key read at startup.
     */
    it('starts with empty local settings when the stored value is not JSON', () => {
      localStorage.setItem(readKey, '{not json');

      setup();

      expect(config.local).toEqual({});
    });

    /**
     * Verifies: no stored value starts from empty local settings.
     * Interacts with: localStorage (empty).
     * Data: nothing stored.
     */
    it('starts with empty local settings when nothing is stored', () => {
      setup();

      expect(config.local).toEqual({});
    });

    /**
     * Verifies: updateLocal merges into the local settings and writes the merged settings to local storage.
     * Interacts with: localStorage.
     * Data: a stored theme, then an update to browseTerm.
     */
    it('merges an update into the local settings and stores it', () => {
      localStorage.setItem(readKey, JSON.stringify({ theme: 'dark-theme' }));
      setup();

      config.updateLocal({ browseTerm: 'web' });

      expect(config.local).toEqual({ theme: 'dark-theme', browseTerm: 'web' });
      expect(JSON.parse(localStorage.getItem(config.storageKey)!)).toEqual({ theme: 'dark-theme', browseTerm: 'web' });
    });

    /**
     * Verifies: clearStorage removes the saved local settings.
     * Interacts with: localStorage.
     * Data: a saved last URL.
     */
    it('clears the saved local settings', () => {
      setup();
      config.updateLocal({ last: '/topo/ws1' });

      config.clearStorage();

      expect(localStorage.getItem(config.storageKey)).toBeNull();
    });

    /**
     * Verifies: lastUrl returns the saved last URL once, and '' on every later read.
     * Interacts with: localStorage.
     * Data: a stored last URL /topo/ws1.
     */
    it('restores the last URL only once', () => {
      localStorage.setItem(readKey, JSON.stringify({ last: '/topo/ws1' }));
      setup();

      expect(config.lastUrl).toBe('/topo/ws1');
      expect(config.lastUrl).toBe('');
    });

    /**
     * Verifies: after updateLocal, lastUrl no longer restores the saved URL.
     * Interacts with: localStorage.
     * Data: a stored last URL, then an update before the first read.
     */
    it('skips restoring the last URL once local settings have been updated', () => {
      localStorage.setItem(readKey, JSON.stringify({ last: '/topo/ws1' }));
      setup();

      config.updateLocal({ last: '/topo/ws2' });

      expect(config.lastUrl).toBe('');
    });
  });
});
