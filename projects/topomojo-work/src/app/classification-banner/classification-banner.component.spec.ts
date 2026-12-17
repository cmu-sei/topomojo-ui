// Copyright 2026 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DOCUMENT } from '@angular/common';
import { ComnHeaderBarComponent, ComnHeaderBarSettings } from '@cmusei/crucible-common/header-bar';
import { ReplaySubject } from 'rxjs';
import { ConfigService, Settings } from '../config.service';
import { renderComponent } from '../test-utils/render-component';
import { fakeResizeObserver } from '../test-utils/resize-observer';
import { BANNER_HEIGHT_PROPERTY, ClassificationBannerComponent } from './classification-banner.component';

const sharedSettings: ComnHeaderBarSettings = {
  enabled: true,
  banner_background_color: '#007a33ff',
  classification_text: 'UNCLASSIFIED // FOR TRAINING USE ONLY',
  classification_text_color: '#ffffff',
  classification_text_fontsize: '14',
  message_text: 'LOCAL DEVELOPMENT',
  message_text_color: '#ffff00',
  message_text_fontsize: '14'
};

function settingsWith(headerBar?: Partial<ComnHeaderBarSettings>): Settings {
  return { oidc: {} as Settings['oidc'], HeaderBarSettings: headerBar };
}

// The library covers its own defaults; these cover TopoMojo's wiring, with the real header bar.
describe('ClassificationBannerComponent', () => {
  let settings$: ReplaySubject<Settings>;

  // jsdom's window is not framed, so only the framed case substitutes the document the library reads.
  async function create(framed = false) {
    const config = { settings$ } satisfies Pick<ConfigService, 'settings$'>;
    const view = { self: {}, top: {} };
    if (!framed) {
      view.top = view.self;
    }
    const result = await renderComponent(ClassificationBannerComponent, {
      providers: [{ provide: ConfigService, useValue: config }],
      configureTestBed: (tb) => {
        if (framed) {
          tb.overrideComponent(ComnHeaderBarComponent, {
            add: { providers: [{ provide: DOCUMENT, useValue: { defaultView: view } }] }
          });
          // Recompiles the banner too. Its compiled template keeps the header bar's definition from
          // the first render in this worker (the AppModule test renders the real banner), so without
          // this the override above never reaches the header bar.
          tb.overrideComponent(ClassificationBannerComponent, { set: { imports: [ComnHeaderBarComponent] } });
        }
      },
    });
    return { ...result, host: result.fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    settings$ = new ReplaySubject<Settings>(1);
    settings$.next(settingsWith(sharedSettings));
  });

  afterEach(() => {
    document.documentElement.style.removeProperty(BANNER_HEIGHT_PROPERTY);
  });

  /**
   * Verifies: the library banner renders TopoMojo's HeaderBarSettings: background color, both lines of text, and
   * their font size and color.
   * Interacts with: the real ComnHeaderBarComponent, a ConfigService stub's settings$.
   * Data: an enabled banner with classification and message text.
   */
  it('renders the library banner from HeaderBarSettings', async () => {
    const { host } = await create();
    const bar = host.querySelector<HTMLElement>('comn-header-bar .message-bar');
    const lines = bar?.querySelectorAll<HTMLElement>(':scope > div') ?? [];

    expect(bar?.style.backgroundColor).toBe('rgb(0, 122, 51)');
    expect(lines.length).toBe(2);
    expect(lines[0].textContent?.trim()).toBe('UNCLASSIFIED // FOR TRAINING USE ONLY');
    expect(lines[0].style.fontSize).toBe('14px');
    expect(lines[1].textContent?.trim()).toBe('LOCAL DEVELOPMENT');
    expect(lines[1].style.color).toBe('rgb(255, 255, 0)');
  });

  /**
   * Verifies: settings without a HeaderBarSettings block render no banner.
   * Interacts with: the real ComnHeaderBarComponent, a ConfigService stub's settings$.
   * Data: settings with HeaderBarSettings undefined.
   */
  it('renders nothing when the setting is absent', async () => {
    settings$.next(settingsWith(undefined));
    const { host } = await create();
    expect(host.querySelector('.message-bar')).toBeNull();
  });

  /**
   * Verifies: inside a frame the banner is left to the parent page.
   * Interacts with: the real ComnHeaderBarComponent with a document whose window is framed.
   * Data: the enabled banner settings.
   */
  it('renders nothing inside a frame', async () => {
    const { host } = await create(true);
    expect(host.querySelector('.message-bar')).toBeNull();
  });

  /**
   * Verifies: the banner follows later settings emissions: disabled hides it, enabled again shows it.
   * Interacts with: the real ComnHeaderBarComponent, a ConfigService stub's settings$.
   * Data: the shared settings, then enabled false, then the shared settings again.
   */
  it('follows settings changes', async () => {
    const { host, fixture } = await create();
    settings$.next(settingsWith({ ...sharedSettings, enabled: false }));
    fixture.detectChanges();
    expect(host.querySelector('.message-bar')).toBeNull();

    settings$.next(settingsWith(sharedSettings));
    fixture.detectChanges();
    expect(host.querySelector('.message-bar')).not.toBeNull();
  });

  /**
   * Verifies: the banner's host keeps a normal line height under Bootstrap's 1.5 body line height.
   * Interacts with: the component stylesheet, getComputedStyle.
   * Data: body line-height 1.5.
   */
  it('uses normal line height whatever the page sets', async () => {
    document.body.style.lineHeight = '1.5';
    try {
      const { host } = await create();
      expect(getComputedStyle(host).lineHeight).toBe('normal');
    } finally {
      document.body.style.removeProperty('line-height');
    }
  });

  /**
   * Verifies: on each resize the host's measured height is published on <html> as --classification-banner-height
   * (0px once the banner goes away), and destroying the component stops observing and removes the property.
   * jsdom has no layout or ResizeObserver: a fake observer stands in for the browser's resize notifications and a
   * getBoundingClientRect spy for the measured height.
   * Interacts with: a fake ResizeObserver (test-utils/resize-observer.ts), the host's getBoundingClientRect
   * (spied), document.documentElement.style.
   * Data: the shared settings measured at 46px, then no HeaderBarSettings measured at 0px.
   */
  it('publishes its height for viewport-sized layouts and clears it when destroyed', async () => {
    const observer = fakeResizeObserver();
    const { host, fixture } = await create();
    const rect = vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ height: 46 } as DOMRect);
    expect(observer.observing(host)).toBe(true);
    observer.resize(host);

    const root = document.documentElement.style;
    expect(host.querySelector('.message-bar')).toBeVisible();
    expect(root.getPropertyValue(BANNER_HEIGHT_PROPERTY)).toBe('46px');

    settings$.next(settingsWith(undefined));
    fixture.detectChanges();
    expect(host.querySelector('.message-bar')).toBeNull();
    rect.mockReturnValue({ height: 0 } as DOMRect);
    observer.resize(host);
    expect(root.getPropertyValue(BANNER_HEIGHT_PROPERTY)).toBe('0px');

    fixture.destroy();
    expect(root.getPropertyValue(BANNER_HEIGHT_PROPERTY)).toBe('');
    expect(observer.observing(host)).toBe(false);
  });

  /**
   * Verifies: without ResizeObserver (jsdom, old browsers) the component still renders and publishes no height.
   * Interacts with: the real ComnHeaderBarComponent, document.documentElement.style.
   * Data: the shared settings; no ResizeObserver global.
   */
  it('publishes no height where ResizeObserver is missing', async () => {
    expect(typeof ResizeObserver).toBe('undefined');
    const { host, fixture } = await create();

    expect(host.querySelector('.message-bar')).not.toBeNull();
    expect(document.documentElement.style.getPropertyValue(BANNER_HEIGHT_PROPERTY)).toBe('');
    fixture.destroy();
  });
});
