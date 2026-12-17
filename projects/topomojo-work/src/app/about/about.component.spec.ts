// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import userEvent from '@testing-library/user-event';
import { screen, within } from '@testing-library/angular';
import { AlertModule } from 'ngx-bootstrap/alert';
import { environment } from '../../environments/environment';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { ErrorDivComponent } from '../utility/error-div/error-div.component';
import { renderComponent } from '../test-utils/render-component';
import { AboutComponent } from './about.component';

describe('AboutComponent', () => {
  const repo = 'https://github.com/cmu-sei/TopoMojo';
  const docs = 'https://cmu-sei.github.io/crucible/topomojo';
  const license = 'https://github.com/cmu-sei/TopoMojo/blob/master/LICENSE.md';

  async function renderAbout() {
    const result = await renderComponent(AboutComponent, { declarations: [ErrorDivComponent, CamelspacePipe], imports: [AlertModule] });
    const http = TestBed.inject(HttpTestingController);
    /** Answers settings.json, then (unless it failed) the version request at the expected URL. */
    const answer = (settings: object | null, versionUrl = '/api/health/version', version: string | null = '2.5.0+build.7') => {
      const req = http.expectOne('assets/settings.json');
      if (settings === null) {
        req.flush('missing', { status: 404, statusText: 'Not Found' });
      } else {
        req.flush(settings);
        const versionReq = http.expectOne(versionUrl);
        expect(versionReq.request.responseType).toBe('text');
        if (version === null) {
          versionReq.flush('down', { status: 503, statusText: 'Unavailable' });
        } else {
          versionReq.flush(version);
        }
      }
      result.fixture.detectChanges();
      http.verify();
    };
    const resources = () => screen.queryByRole('heading', { name: 'Resources' })?.closest('section') ?? null;
    return { ...result, answer, resources };
  }

  /**
   * Verifies: the component mounts with the default test providers.
   * Interacts with: getDefaultProviders (placeholders and stubs only).
   * Data: no inputs beyond what the template needs to render.
   */
  it('renders with the default test providers', async () => {
    const { fixture } = await renderComponent(AboutComponent, {
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    });

    expect(fixture.componentInstance).toBeInstanceOf(AboutComponent);
    expect(fixture.nativeElement).toBeInTheDocument();
  });

  /**
   * Verifies: the page shows the UI version and the API version without its build metadata.
   * Interacts with: HttpTestingController (assets/settings.json, then /api/health/version as text).
   * Data: empty settings; the API answers 2.5.0+build.7.
   */
  it('shows the UI and API versions', async () => {
    const { answer } = await renderAbout();

    answer({});

    expect(screen.getByRole('heading', { level: 1, name: 'TopoMojo' })).toBeInTheDocument();
    expect(screen.getByText(`Versions: UI ${environment.VERSION}, API 2.5.0`)).toBeInTheDocument();
  });

  /**
   * Verifies: until the version arrives (or when it is empty) the API version shows a dash.
   * Interacts with: HttpTestingController (the version request answers '').
   * Data: empty settings; an empty version body.
   */
  it('keeps a dash for an empty API version', async () => {
    const { answer } = await renderAbout();
    expect(screen.getByText(`Versions: UI ${environment.VERSION}, API —`)).toBeInTheDocument();

    answer({}, '/api/health/version', '');

    expect(screen.getByText(`Versions: UI ${environment.VERSION}, API —`)).toBeInTheDocument();
  });

  /**
   * Verifies: the version is read from the configured apphost, without its trailing slash.
   * Interacts with: HttpTestingController (the version request URL).
   * Data: apphost https://mojo.spec/.
   */
  it('asks the configured apphost for the API version', async () => {
    const { answer } = await renderAbout();

    answer({ apphost: 'https://mojo.spec/' }, 'https://mojo.spec/api/health/version');

    expect(screen.getByText(`Versions: UI ${environment.VERSION}, API 2.5.0`)).toBeInTheDocument();
  });

  /**
   * Verifies: by default the page links the source code, documentation and license, and the full license.
   * Interacts with: HttpTestingController (empty settings).
   * Data: no docsUrl, external links allowed.
   */
  it('links the default resources', async () => {
    const { answer, resources } = await renderAbout();

    answer({});

    const list = within(resources()!);
    expect(list.getByRole('link', { name: 'Source code (GitHub)' })).toHaveAttribute('href', repo);
    expect(list.getByRole('link', { name: 'Documentation' })).toHaveAttribute('href', docs);
    expect(list.getByRole('link', { name: 'License' })).toHaveAttribute('href', license);
    expect(screen.getByRole('link', { name: 'View full license' })).toHaveAttribute('href', license);
    expect(screen.getByRole('link', { name: 'Documentation' })).toHaveAttribute('target', '_blank');
  });

  /**
   * Verifies: a configured docsUrl replaces the default documentation link.
   * Interacts with: HttpTestingController (settings with docsUrl).
   * Data: docsUrl ' https://docs.spec/mojo ' (with spaces).
   */
  it('links the configured documentation', async () => {
    const { answer } = await renderAbout();

    answer({ docsUrl: ' https://docs.spec/mojo ' });

    expect(screen.getByRole('link', { name: 'Documentation' })).toHaveAttribute('href', 'https://docs.spec/mojo');
    expect(screen.getByRole('link', { name: 'Source code (GitHub)' })).toHaveAttribute('href', repo);
  });

  /**
   * Verifies: with external links disabled only a configured documentation link remains.
   * Interacts with: HttpTestingController (settings with disableExternalLinks and docsUrl).
   * Data: disableExternalLinks true, docsUrl https://docs.local/mojo.
   */
  it('shows only the configured documentation when external links are disabled', async () => {
    const { answer, resources } = await renderAbout();

    answer({ disableExternalLinks: true, docsUrl: 'https://docs.local/mojo' });

    const list = within(resources()!);
    expect(list.getAllByRole('link')).toHaveLength(1);
    expect(list.getByRole('link', { name: 'Documentation' })).toHaveAttribute('href', 'https://docs.local/mojo');
    expect(screen.queryByRole('link', { name: 'View full license' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Source code (GitHub)' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: with external links disabled and no docsUrl the resources sidebar is gone and the main column is full width.
   * Interacts with: HttpTestingController (settings with disableExternalLinks only).
   * Data: disableExternalLinks true.
   */
  it('drops the resources sidebar when no link is left', async () => {
    const { answer, resources, container } = await renderAbout();

    answer({ disableExternalLinks: true });

    expect(resources()).toBeNull();
    expect(screen.queryAllByRole('link')).toEqual([]);
    expect(container.querySelector('aside')).toBeNull();
    expect(container.querySelector('main')).toHaveClass('col-lg-12');
    expect(container.querySelector('main')).not.toHaveClass('col-lg-8');
  });

  /**
   * Verifies: a failed settings or version request shows API ERROR! in the versions line and the message in
   * the sidebar's error section.
   * Interacts with: HttpTestingController (settings.json answers 404; separately, the version request answers 503),
   * real ErrorDivComponent.
   * Data: each failure in turn.
   */
  it.each([
    ['settings.json', null, null],
    ['the version request', {}, null],
  ] as const)('shows the message when %s fails', async (_which, settings, version) => {
    const { answer, fixture } = await renderAbout();

    answer(settings, '/api/health/version', version);

    expect(screen.getByText(`Versions: UI ${environment.VERSION}, API API ERROR!`)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to load API version.');
    expect(fixture.nativeElement.querySelector('main')).toHaveClass('col-lg-8');
  });

  /**
   * Verifies: dismissing the version error removes the sidebar when it has no links, and the main column goes back to
   * full width.
   * Interacts with: HttpTestingController (the version request answers 503), real ErrorDivComponent's Close button.
   * Data: disableExternalLinks true, so the error is the sidebar's only content.
   */
  it('drops the sidebar when the only error is dismissed', async () => {
    const { answer, container, fixture } = await renderAbout();
    answer({ disableExternalLinks: true }, '/api/health/version', null);
    expect(container.querySelector('aside')).not.toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    fixture.detectChanges();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(container.querySelector('aside')).toBeNull();
    expect(container.querySelector('main')).toHaveClass('col-lg-12');
  });
});
