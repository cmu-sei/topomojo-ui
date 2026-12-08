// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { Observable, of, Subject, throwError } from 'rxjs';
import { AdminService, TemplateSource, TemplateSourceReport } from '../../api/admin.service';
import { ApiStub } from '../../test-utils/api-stub';
import { renderComponent } from '../../test-utils/render-component';
import { ClipspanComponent } from '../../utility/clipspan/clipspan.component';
import { SpinnerComponent } from '../../utility/spinner/spinner.component';
import { DiskBrowserComponent } from './disk-browser.component';

const sources: TemplateSource[] = [
  { name: 'ubuntu.vmdk', isGlobal: true, modified: '2026-02-01T12:00:00Z' },
  { name: 'Alpine.vmdk', isGlobal: true, modified: '2026-03-01T12:00:00Z' },
  { name: 'kali-ws.vmdk', isGlobal: false, workspaceId: 'ws-1', workspaceName: 'Red Team', templateName: 'kali' },
  { name: 'win-old.vmdk', isGlobal: false, workspaceId: 'ws-2', workspaceName: '(deleted)', modified: '2026-01-01T12:00:00Z' },
];

function report(overrides: Partial<TemplateSourceReport> = {}): TemplateSourceReport {
  return { enabled: true, field: 'disks', sources, ...overrides };
}

describe('DiskBrowserComponent', () => {
  async function renderDisks(reply: () => Observable<TemplateSourceReport> = () => of(report())) {
    const adminApi = {
      getTemplateSources: vi.fn(reply),
    } satisfies ApiStub<AdminService>;
    const result = await renderComponent(DiskBrowserComponent, {
      declarations: [ClipspanComponent, SpinnerComponent],
      imports: [FontAwesomeModule, ButtonsModule],
      providers: [{ provide: AdminService, useValue: adminApi }],
    });
    const user = userEvent.setup();
    return { ...result, adminApi, user };
  }

  /** The listed names, top to bottom. */
  function names(): string[] {
    const table = screen.queryByRole('table');
    if (!table) {
      return [];
    }
    return within(table).getAllByRole('row').slice(1)
      .map((row) => row.querySelector('.name-cell')?.textContent?.trim() ?? '');
  }

  /**
   * Verifies: by default only global disks are listed, by name A to Z, with an "n of N" count and the
   * vSphere help text and Modified date column.
   * Interacts with: AdminService.getTemplateSources, real ClipspanComponent.
   * Data: two global and two workspace disks, field "disks".
   */
  it('lists the global disks by name with a count', async () => {
    const { adminApi } = await renderDisks();

    expect(adminApi.getTemplateSources).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: 'Disks' })).toBeInTheDocument();
    expect(screen.getByText(/vSphere VMDK disk files/)).toBeInTheDocument();
    expect(names()).toEqual(['Alpine.vmdk', 'ubuntu.vmdk']);
    expect(screen.getByText('2 of 4')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Modified/ })).toBeInTheDocument();
    expect(screen.getAllByText('Global')).toHaveLength(2);
  });

  /**
   * Verifies: each date shows in the en-US short form with its time zone.
   * Interacts with: the date column.
   * Data: Alpine.vmdk modified 2026-03-01T12:00:00Z.
   */
  it('formats the modified date in en-US with the time zone', async () => {
    await renderDisks();
    const expected = new Date('2026-03-01T12:00:00Z').toLocaleString('en-US', {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
    }).replace(/\s+/g, ' ');

    const row = screen.getByText('Alpine.vmdk').closest('tr') as HTMLElement;
    expect(within(row).getByText(expected)).toBeInTheDocument();
  });

  /**
   * Verifies: turning Global Only off also lists workspace disks, with the workspace name, a (deleted)
   * badge for a deleted workspace and the template that uses the disk.
   * Interacts with: the ngx-bootstrap btnCheckbox Global Only toggle.
   * Data: two global and two workspace disks.
   */
  it('lists workspace disks once Global Only is off', async () => {
    const { user } = await renderDisks();

    await user.click(screen.getByRole('button', { name: 'Global Only' }));

    expect(names()).toEqual(['Alpine.vmdk', 'kali-ws.vmdk', 'ubuntu.vmdk', 'win-old.vmdk']);
    expect(screen.getByText('4 of 4')).toBeInTheDocument();
    expect(screen.getByText('Red Team')).toBeInTheDocument();
    expect(screen.getByText('Template: kali')).toBeInTheDocument();
    expect(screen.getByText('(deleted)')).toHaveClass('badge');
  });

  /**
   * Verifies: the search narrows the list by disk, workspace or template name, ignoring case.
   * Interacts with: the search box.
   * Data: Global Only off; searches "red" (a workspace name), "KALI" (a template name) and "alp" (a disk name).
   */
  it.each([
    ['red', ['kali-ws.vmdk']],
    ['KALI', ['kali-ws.vmdk']],
    ['alp', ['Alpine.vmdk']],
  ])('narrows the list with the search "%s"', async (term, expected) => {
    const { user } = await renderDisks();
    await user.click(screen.getByRole('button', { name: 'Global Only' }));

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), term);

    expect(names()).toEqual(expected);
    expect(screen.getByText(`${expected.length} of 4`)).toBeInTheDocument();
  });

  /**
   * Verifies: a search that matches nothing explains how to widen it, naming Global Only while it is on.
   * Interacts with: the search box and the Global Only toggle.
   * Data: search "zzz" with Global Only on, then off.
   */
  it('explains how to widen a search that matches nothing', async () => {
    const { user } = await renderDisks();

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz');
    expect(screen.getByText(/No matches\./)).toHaveTextContent('No matches. Clear the search or turn off Global Only.');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Global Only' }));
    expect(screen.getByText(/No matches\./)).toHaveTextContent(/^No matches\. Clear the search\.$/);
  });

  /**
   * Verifies: with only workspace disks and Global Only on, the page says to turn Global Only off.
   * Interacts with: AdminService.getTemplateSources.
   * Data: one workspace disk, no global disks.
   */
  it('suggests turning off Global Only when only workspace disks exist', async () => {
    await renderDisks(() => of(report({ sources: [sources[2]] })));

    expect(screen.getByText(/No matches\./)).toHaveTextContent('No matches. Turn off Global Only to see workspace entries.');
    expect(screen.getByText('0 of 1')).toBeInTheDocument();
  });

  /**
   * Verifies: an empty report says None found.
   * Interacts with: AdminService.getTemplateSources.
   * Data: enabled report with no sources.
   */
  it('says None found when there are no disks', async () => {
    await renderDisks(() => of(report({ sources: [] })));

    expect(screen.getByText('None found.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a report from an API with template sources turned off explains the setting and shows no search.
   * Interacts with: AdminService.getTemplateSources.
   * Data: enabled false.
   */
  it('explains how to turn the list on when the API has it off', async () => {
    await renderDisks(() => of({ enabled: false, sources: [] }));

    expect(screen.getByText(/The Disks tab is turned off/)).toHaveTextContent('Core__EnableTemplateSources');
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a Proxmox report is titled Template VMs with a Created date column.
   * Interacts with: AdminService.getTemplateSources.
   * Data: field "template", sources with a created date.
   */
  it('titles a Proxmox report Template VMs with a Created column', async () => {
    await renderDisks(() => of(report({
      field: 'template',
      sources: [{ name: 'debian-12', isGlobal: true, created: '2026-05-01T00:00:00Z' }],
    })));

    expect(screen.getByRole('heading', { name: 'Template VMs' })).toBeInTheDocument();
    expect(screen.getByText(/Proxmox template VMs/)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Created/ })).toBeInTheDocument();
    expect(names()).toEqual(['debian-12']);
  });

  /**
   * Verifies: clicking Name again sorts Z to A, and the arrow follows the direction.
   * Interacts with: the Name sort header.
   * Data: two global disks.
   */
  it('reverses the name order on a second click', async () => {
    const { user } = await renderDisks();
    const header = screen.getByRole('button', { name: 'Name' });
    expect(header.querySelector('svg')?.getAttribute('data-icon')).toBe('sort-up');

    await user.click(header);

    expect(names()).toEqual(['ubuntu.vmdk', 'Alpine.vmdk']);
    expect(header.querySelector('svg')?.getAttribute('data-icon')).toBe('sort-down');
  });

  /**
   * Verifies: the Workspace sort keeps global disks first in both directions and orders the rest by workspace.
   * Interacts with: the Workspace sort header.
   * Data: Global Only off; workspaces "Red Team" and "(deleted)".
   */
  it('keeps global disks first when sorting by workspace', async () => {
    const { user } = await renderDisks();
    await user.click(screen.getByRole('button', { name: 'Global Only' }));
    const header = screen.getByRole('button', { name: 'Workspace' });

    await user.click(header);
    expect(names()).toEqual(['ubuntu.vmdk', 'Alpine.vmdk', 'win-old.vmdk', 'kali-ws.vmdk']);

    await user.click(header);
    expect(names()).toEqual(['ubuntu.vmdk', 'Alpine.vmdk', 'kali-ws.vmdk', 'win-old.vmdk']);
  });

  /**
   * Verifies: the date sort puts undated disks last in both directions.
   * Interacts with: the Modified sort header.
   * Data: Global Only off; kali-ws.vmdk has no date.
   */
  it('keeps undated disks last when sorting by date', async () => {
    const { user } = await renderDisks();
    await user.click(screen.getByRole('button', { name: 'Global Only' }));
    const header = screen.getByRole('button', { name: 'Modified' });

    await user.click(header);
    expect(names()).toEqual(['win-old.vmdk', 'ubuntu.vmdk', 'Alpine.vmdk', 'kali-ws.vmdk']);

    await user.click(header);
    expect(names()).toEqual(['Alpine.vmdk', 'ubuntu.vmdk', 'win-old.vmdk', 'kali-ws.vmdk']);
  });

  /**
   * Verifies: the first load shows a spinner, and the list replaces it when the reply arrives.
   * Interacts with: AdminService.getTemplateSources (a pending Subject), real SpinnerComponent.
   * Data: one reply pushed after render.
   */
  it('shows a spinner until the first report arrives', async () => {
    const reply = new Subject<TemplateSourceReport>();
    const { fixture, container } = await renderDisks(() => reply);

    expect(container.querySelector('app-spinner')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    reply.next(report());
    fixture.detectChanges();

    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(names()).toEqual(['Alpine.vmdk', 'ubuntu.vmdk']);
  });

  /**
   * Verifies: Refresh asks again, keeps the last list on screen and disables itself until the reply arrives.
   * Interacts with: AdminService.getTemplateSources (a fresh pending Subject per call).
   * Data: a first report, then a refresh whose reply holds only ubuntu.vmdk.
   */
  it('keeps the list on screen while a refresh loads', async () => {
    const replies: Subject<TemplateSourceReport>[] = [];
    const { fixture, adminApi, user, container } = await renderDisks(() => {
      const r = new Subject<TemplateSourceReport>();
      replies.push(r);
      return r;
    });
    replies[0].next(report());
    fixture.detectChanges();

    const refresh = screen.getByRole('button', { name: 'Refresh' });
    await user.click(refresh);

    expect(adminApi.getTemplateSources).toHaveBeenCalledTimes(2);
    expect(refresh).toBeDisabled();
    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(names()).toEqual(['Alpine.vmdk', 'ubuntu.vmdk']);

    replies[1].next(report({ sources: [sources[0]] }));
    fixture.detectChanges();

    expect(refresh).toBeEnabled();
    expect(names()).toEqual(['ubuntu.vmdk']);
  });

  /**
   * Verifies: each kind of load failure shows its message.
   * Interacts with: AdminService.getTemplateSources (throws an HttpErrorResponse).
   * Data: 404, status 0, a 400 with the API's message, and a 500 whose message is the bare "Error".
   */
  it.each([
    [404, undefined, 'This TopoMojo API doesn\'t list disks or template VMs. Upgrade the API to use the Disks tab.'],
    [0, undefined, 'TopoMojo\'s API couldn\'t be reached. Check that it\'s running, then Refresh.'],
    [400, { message: 'Template sources need a vSphere or Proxmox hypervisor.' }, 'Template sources need a vSphere or Proxmox hypervisor.'],
    [500, { message: 'Error' }, 'The list could not be loaded (HTTP 500).'],
  ])('shows the message for an HTTP %s failure', async (status, error, message) => {
    await renderDisks(() => throwError(() => new HttpErrorResponse({ status, error })));

    expect(screen.getByText(message)).toHaveClass('alert-danger');
    expect(screen.getByRole('heading', { name: 'Disks' })).toBeInTheDocument();
  });

  /**
   * Verifies: Refresh on the error asks again and shows the list once the API answers.
   * Interacts with: AdminService.getTemplateSources (fails once, then succeeds).
   * Data: a 503, then a report.
   */
  it('asks again from the error message and shows the list', async () => {
    let calls = 0;
    const { adminApi, user } = await renderDisks(() =>
      calls++ === 0 ? throwError(() => new HttpErrorResponse({ status: 503 })) : of(report()),
    );
    expect(screen.getByText('The list could not be loaded (HTTP 503).')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    expect(adminApi.getTemplateSources).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('The list could not be loaded (HTTP 503).')).not.toBeInTheDocument();
    expect(names()).toEqual(['Alpine.vmdk', 'ubuntu.vmdk']);
  });
});
