// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { formatDate } from '@angular/common';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, of, Subject, throwError } from 'rxjs';
import { delay } from 'rxjs/operators';
import { AdminService, HypervisorCapacity } from '../../api/admin.service';
import { CachedConnection, JanitorReport } from '../../api/gen/models';
import { ApiStub } from '../../test-utils/api-stub';
import { recordEmissions } from '../../test-utils/record-emissions';
import { renderComponent } from '../../test-utils/render-component';
import { ClipspanComponent } from '../../utility/clipspan/clipspan.component';
import { DashboardComponent } from './dashboard.component';

const connections: CachedConnection[] = [
  { id: 'c1', profileName: 'Ada Lovelace' },
  { id: 'c2', profileName: 'Grace Hopper' },
];

const reports: JanitorReport[] = [
  { id: 'ws-b', name: 'bravo', reason: 'Idle', age: '2026-02-01T00:00:00Z', ownerName: 'Zed', vmCount: 3 },
  { id: 'ws-a', name: 'alpha', reason: 'Expired', age: '2026-03-01T00:00:00Z', ownerName: 'Amy', vmCount: 1 },
  { id: 'ws-c', name: 'charlie', reason: 'Unused', age: '2026-01-01T00:00:00Z', ownerName: 'Max', vmCount: 2 },
];

const capacity: HypervisorCapacity = {
  provider: 'vsphere',
  asOf: '2026-06-01T14:05:00Z',
  nodes: [
    { name: 'esx-1', available: true, memoryTotalMb: 16 * 1024, memoryUsedMb: 8 * 1024, cpuCores: 8, cpuUsagePercent: 42.4 },
    { name: 'esx-2', available: false, memoryTotalMb: 0, memoryUsedMb: 0, cpuCores: 16, cpuUsagePercent: 95 },
  ],
  storage: [
    { name: 'vsan', node: 'esx-1', shared: true, available: true, totalMb: 20480 * 1024, usedMb: 512 * 1024 },
  ],
};

describe('DashboardComponent', () => {
  // Connections and capacity load through debounceTime(500) and a 60 s interval, which
  // rxjs schedules with setInterval and measures with Date.now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderDashboard(
    janitor: JanitorReport[] = reports,
    readCapacity: () => Observable<HypervisorCapacity> = () => of(capacity),
  ) {
    const adminApi = {
      listConnections: vi.fn(() => of(connections)),
      getCapacity: vi.fn(readCapacity),
      createAnnouncement: vi.fn((_text: string) => of(true)),
      cleanup: vi.fn(() => of(janitor.map((r) => ({ ...r })))),
    } satisfies ApiStub<AdminService>;
    const result = await renderComponent(DashboardComponent, {
      declarations: [ClipspanComponent],
      imports: [FontAwesomeModule],
      providers: [{ provide: AdminService, useValue: adminApi }],
    });
    await vi.advanceTimersByTimeAsync(500);
    result.fixture.detectChanges();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    return { ...result, adminApi, user };
  }

  /** The capacity table row whose first cell starts with `name`. */
  function capacityRow(name: string): HTMLElement {
    const cell = screen.getAllByRole('cell').find((td) => td.textContent?.trim().startsWith(name));
    return cell?.closest('tr') as HTMLElement;
  }

  /** Testing Library-style text: runs of whitespace collapsed. */
  function text(el: Element): string {
    return (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  /** The janitor rows' workspace names, top to bottom. */
  function janitorNames(): string[] {
    return screen.queryAllByRole('link').map((a) => a.textContent?.trim() ?? '');
  }

  /**
   * Verifies: the users connected to the hub are listed by profile name.
   * Interacts with: AdminService.listConnections.
   * Data: two cached connections.
   */
  it('lists the connected users', async () => {
    const { adminApi } = await renderDashboard();

    expect(adminApi.listConnections).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
  });

  /**
   * Verifies: the connection list is asked for again every minute.
   * Interacts with: AdminService.listConnections, the 60 s interval.
   * Data: 60.5 s of fake time after the first load.
   */
  it('reloads the connections every minute', async () => {
    const { adminApi } = await renderDashboard();

    await vi.advanceTimersByTimeAsync(60_500);

    expect(adminApi.listConnections).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: the capacity section shows Loading until the first read returns, then the host table.
   * Interacts with: AdminService.getCapacity.
   * Data: a read that has not answered yet, then answers with two hosts.
   */
  it('shows Loading until the first capacity read returns', async () => {
    const read = new Subject<HypervisorCapacity>();
    const { fixture, adminApi } = await renderDashboard(reports, () => read);

    expect(adminApi.getCapacity).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Loading…')).toBeInTheDocument();

    read.next(capacity);
    fixture.detectChanges();

    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Host' })).toBeInTheDocument();
  });

  /**
   * Verifies: the capacity stream emits nothing until the first read returns, then exactly one view for it.
   * Interacts with: DashboardComponent.capacity (its 500 ms debounce), AdminService.getCapacity.
   * Data: a read sent after the debounce that answers 1 s later.
   */
  it('emits nothing until the first capacity read returns, then one view', async () => {
    const adminApi = {
      getCapacity: vi.fn(() => of(capacity).pipe(delay(1000))),
      listConnections: vi.fn(() => of([])),
    };
    const views = recordEmissions(new DashboardComponent(adminApi as unknown as AdminService).capacity);

    await vi.advanceTimersByTimeAsync(500);
    expect(adminApi.getCapacity).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(views).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(views).toEqual([{ data: capacity }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(views).toEqual([{ data: capacity }]);
  });

  /**
   * Verifies: each host row shows its memory as a percentage and used of total, and its CPU percentage and cores,
   * with a bar per figure.
   * Interacts with: AdminService.getCapacity, the usage bar template.
   * Data: esx-1 with 8 of 16 GB memory and 42.4% of 8 cores.
   */
  it('lists each host with its memory and CPU use', async () => {
    await renderDashboard();

    const row = capacityRow('esx-1');
    expect(text(row)).toContain('50% · 8.0 GB of 16.0 GB');
    expect(text(row)).toContain('42% · 8 cores');
    const memory = screen.getByRole('progressbar', { name: 'Memory on esx-1' });
    expect(memory).toHaveAttribute('aria-valuenow', '50');
    expect(memory.firstElementChild).toHaveClass('bg-success');
    expect(memory.firstElementChild).toHaveStyle({ width: '50%' });
    expect(screen.getByRole('progressbar', { name: 'CPU on esx-1' })).toHaveAttribute('aria-valuenow', '42.4');
  });

  /**
   * Verifies: bars are green below 75%, amber from 75% and red from 90%.
   * Interacts with: the usage bar template.
   * Data: one host per threshold, CPU at 74, 75, 89 and 90 percent.
   */
  it.each([
    [74, 'bg-success'],
    [75, 'bg-warning'],
    [89, 'bg-warning'],
    [90, 'bg-danger'],
  ])('colours a %i%% bar %s', async (percent, level) => {
    const node = { ...capacity.nodes[0], cpuUsagePercent: percent };
    await renderDashboard(reports, () => of({ ...capacity, nodes: [node], storage: [] }));

    expect(screen.getByRole('progressbar', { name: 'CPU on esx-1' }).firstElementChild).toHaveClass(level);
  });

  /**
   * Verifies: a CPU figure above 100% fills the bar without overflowing it, and the text keeps the real figure.
   * Interacts with: the usage bar template.
   * Data: CPU at 130%.
   */
  it('caps the bar at 100% when the CPU figure is higher', async () => {
    const node = { ...capacity.nodes[0], cpuUsagePercent: 130 };
    await renderDashboard(reports, () => of({ ...capacity, nodes: [node], storage: [] }));

    const cpu = screen.getByRole('progressbar', { name: 'CPU on esx-1' });
    expect(cpu).toHaveAttribute('aria-valuenow', '100');
    expect(cpu.firstElementChild).toHaveStyle({ width: '100%' });
    expect(text(capacityRow('esx-1'))).toContain('130% · 8 cores');
  });

  /**
   * Verifies: a negative CPU figure leaves the bar empty rather than drawing it backwards.
   * Interacts with: the usage bar template.
   * Data: CPU at -5%.
   */
  it('keeps the bar at 0% when the CPU figure is negative', async () => {
    const node = { ...capacity.nodes[0], cpuUsagePercent: -5 };
    await renderDashboard(reports, () => of({ ...capacity, nodes: [node], storage: [] }));

    const cpu = screen.getByRole('progressbar', { name: 'CPU on esx-1' });
    expect(cpu).toHaveAttribute('aria-valuenow', '0');
    expect(cpu.firstElementChild).toHaveStyle({ width: '0%' });
  });

  /**
   * Verifies: an unavailable host is muted, badged Unavailable and drawn with neutral bars; zero total memory
   * reads 0%.
   * Interacts with: the usage bar template.
   * Data: esx-2, unavailable, with no memory reported and CPU at 95%.
   */
  it('mutes an unavailable host and gives it neutral bars', async () => {
    await renderDashboard();

    const row = capacityRow('esx-2');
    expect(row).toHaveClass('text-muted');
    expect(within(row).getByText('Unavailable')).toBeInTheDocument();
    expect(text(row)).toContain('0% · 0.0 GB of 0.0 GB');
    expect(screen.getByRole('progressbar', { name: 'CPU on esx-2' }).firstElementChild).toHaveClass('bg-secondary');
    expect(capacityRow('esx-1')).not.toHaveClass('text-muted');
  });

  /**
   * Verifies: storage rows show the node, whether the store is shared, and sizes in TB from 1024 GB.
   * Interacts with: AdminService.getCapacity.
   * Data: vsan on esx-1, shared, 512 GB of 20 TB used.
   */
  it('lists the storage with its node, sharing and size', async () => {
    await renderDashboard();

    const row = capacityRow('vsan');
    expect(text(row)).toContain('vsan on esx-1, shared');
    expect(text(row)).toContain('3% · 512 GB of 20.0 TB');
    expect(screen.getByRole('progressbar', { name: 'Storage vsan' })).toHaveAttribute('aria-valuenow', '3');
  });

  /**
   * Verifies: a storage row names only what it has: the node, sharing, or neither.
   * Interacts with: AdminService.getCapacity.
   * Data: three stores: local to esx-1, shared with no node, and neither.
   */
  it.each([
    { node: 'esx-1', shared: false, label: 'local on esx-1' },
    { node: undefined, shared: true, label: 'local shared' },
    { node: undefined, shared: false, label: 'local' },
  ])('labels a store with node $node and shared $shared as "$label"', async ({ node, shared, label }) => {
    const store = { name: 'local', node, shared, available: true, totalMb: 1024, usedMb: 0 };
    await renderDashboard(reports, () => of({ ...capacity, storage: [store] }));

    expect(text(within(capacityRow('local')).getAllByRole('cell')[0])).toBe(label);
  });

  /**
   * Verifies: the storage table is left out when the hypervisor reports no stores.
   * Interacts with: AdminService.getCapacity.
   * Data: capacity with an empty storage list.
   */
  it('leaves out the storage table when there is no storage', async () => {
    await renderDashboard(reports, () => of({ ...capacity, storage: [] }));

    expect(screen.queryByRole('columnheader', { name: 'Storage' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Host' })).toBeInTheDocument();
  });

  /**
   * Verifies: the resource pool line shows the memory left under the pool limit.
   * Interacts with: AdminService.getCapacity.
   * Data: 2048 MB left.
   */
  it('shows the resource pool memory left when it is reported', async () => {
    await renderDashboard(reports, () => of({ ...capacity, poolMemoryFreeMb: 2048 }));

    expect(screen.getByText('Resource pool limit: 2.0 GB of memory left.')).toBeInTheDocument();
  });

  /**
   * Verifies: the resource pool line is left out when the API reports no pool memory.
   * Interacts with: AdminService.getCapacity.
   * Data: capacity without poolMemoryFreeMb.
   */
  it('leaves out the resource pool line when no pool limit is reported', async () => {
    await renderDashboard();

    expect(screen.queryByText(/Resource pool limit/)).not.toBeInTheDocument();
  });

  /**
   * Verifies: the footer names the provider and the time of the figures; an unknown provider shows as sent.
   * Interacts with: the date pipe.
   * Data: one row per provider id, the last one unknown to the UI.
   */
  it.each([
    ['vsphere', 'vSphere'],
    ['proxmox', 'Proxmox'],
    ['mock', 'Mock'],
    ['hyperx', 'hyperx'],
  ])('names the %s provider "%s" with the time of the figures', async (provider, name) => {
    await renderDashboard(reports, () => of({ ...capacity, provider }));

    const asOf = formatDate(capacity.asOf, 'h:mm a z', 'en-US').replace(/\s+/g, ' ');
    expect(screen.getByText(`${name} · as of ${asOf}`)).toBeInTheDocument();
  });

  /**
   * Verifies: Refresh reads the capacity again after the 500 ms debounce, and the figures also reload every minute.
   * Interacts with: AdminService.getCapacity, the 60 s interval.
   * Data: a Refresh click, then 60.5 s of fake time.
   */
  it('reads the capacity again on Refresh and every minute', async () => {
    const { adminApi, user } = await renderDashboard();

    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await vi.advanceTimersByTimeAsync(500);
    expect(adminApi.getCapacity).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(60_500);
    expect(adminApi.getCapacity).toHaveBeenCalledTimes(3);
  });

  /**
   * Verifies: a failed read shows why the figures are unavailable and logs the error.
   * Interacts with: AdminService.getCapacity, console.error.
   * Data: one row per HTTP status: 500, 401, 403 and 0 (no response).
   */
  it.each([
    [500, 'The API returned HTTP 500.'],
    [401, 'Not authorized (HTTP 401).'],
    [403, 'Not authorized (HTTP 403).'],
    [0, 'The API could not be reached.'],
  ])('explains a failed capacity read with HTTP %i', async (status, reason) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new HttpErrorResponse({ status });
    await renderDashboard(reports, () => throwError(() => error));

    expect(screen.getByText(`Hypervisor figures are unavailable. ${reason}`, { exact: false })).toBeInTheDocument();
    expect(logged).toHaveBeenCalledExactlyOnceWith('Hypervisor capacity read failed', error);
    expect(logged.mock.calls[0][1]).toBe(error);
    expect(screen.queryByRole('columnheader', { name: 'Host' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: Retry after a failed read reads again and shows the figures when it succeeds; only the failed read is logged.
   * Interacts with: AdminService.getCapacity, console.error.
   * Data: a 503, then a good read.
   */
  it('shows the figures after Retry succeeds', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reads = [throwError(() => new HttpErrorResponse({ status: 503 })), of(capacity)];
    const { fixture, adminApi, user } = await renderDashboard(reports, () => reads.shift()!);

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await vi.advanceTimersByTimeAsync(500);
    fixture.detectChanges();

    expect(adminApi.getCapacity).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledExactlyOnceWith('Hypervisor capacity read failed', expect.any(HttpErrorResponse));
    expect(screen.queryByText(/Hypervisor figures are unavailable/)).not.toBeInTheDocument();
    expect(capacityRow('esx-1')).toBeInTheDocument();
  });

  /**
   * Verifies: Send posts the typed announcement and clears the message box.
   * Interacts with: AdminService.createAnnouncement, the ngModel textarea.
   * Data: message "Maintenance at 5".
   */
  it('sends the announcement and clears the message', async () => {
    const { adminApi, user } = await renderDashboard();
    const message = screen.getByLabelText('Message');

    await user.type(message, 'Maintenance at 5');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(adminApi.createAnnouncement).toHaveBeenCalledWith('Maintenance at 5');
    expect(message).toHaveValue('');
  });

  /**
   * Verifies: no janitor table shows before a report is run.
   * Interacts with: AdminService.cleanup (not called).
   * Data: a fresh dashboard.
   */
  it('shows no janitor report before Cleanup Report is clicked', async () => {
    const { adminApi } = await renderDashboard();

    expect(adminApi.cleanup).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Sort by cleanup reason.' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: Cleanup Report runs the janitor and lists each report, newest activity first, with its reason,
   * workspace link and id, owner, VM count and date.
   * Interacts with: AdminService.cleanup, the real router link, real ClipspanComponent.
   * Data: three reports dated January, February and March 2026.
   */
  it('runs the janitor and lists the reports by last activity, newest first', async () => {
    const { adminApi, user } = await renderDashboard();

    await user.click(screen.getByRole('button', { name: 'Cleanup Report' }));

    expect(adminApi.cleanup).toHaveBeenCalledTimes(1);
    expect(janitorNames()).toEqual(['alpha', 'bravo', 'charlie']);
    const alpha = screen.getByRole('link', { name: 'alpha' });
    expect(alpha).toHaveAttribute('href', '/topo/ws-a');
    const row = alpha.closest('.row') as HTMLElement;
    expect(within(row).getByText('Expired')).toBeInTheDocument();
    expect(within(row).getByText('ws-a')).toBeInTheDocument();
    expect(within(row).getByText('Amy')).toBeInTheDocument();
    expect(within(row).getByText('1')).toBeInTheDocument();
    // Testing Library collapses the narrow no-break space Intl puts before AM/PM.
    const date = formatDate('2026-03-01T00:00:00Z', 'short', 'en-US').replace(/\s+/g, ' ');
    expect(within(row).getByText(date)).toBeInTheDocument();
  });

  /**
   * Verifies: each sort header sorts the reports ascending on the first click and descending on the second.
   * Interacts with: the janitor sort headers.
   * Data: three reports; one row per column with its expected ascending order.
   */
  it.each([
    ['Sort by cleanup reason.', ['alpha', 'bravo', 'charlie']],
    ['Sort by workspace name.', ['alpha', 'bravo', 'charlie']],
    ['Sort by workspace owner.', ['alpha', 'charlie', 'bravo']],
    ['Sort by VM count.', ['alpha', 'charlie', 'bravo']],
  ])('sorts the janitor reports with "%s"', async (header, ascending) => {
    const { user } = await renderDashboard();
    await user.click(screen.getByRole('button', { name: 'Cleanup Report' }));

    await user.click(screen.getByRole('button', { name: header }));
    expect(janitorNames()).toEqual(ascending);

    await user.click(screen.getByRole('button', { name: header }));
    expect(janitorNames()).toEqual([...ascending].reverse());
  });

  /**
   * Verifies: the last-activity header toggles the default newest-first order to oldest-first.
   * Interacts with: the janitor sort headers.
   * Data: three reports.
   */
  it('sorts the janitor reports oldest first after clicking Last Activity', async () => {
    const { user } = await renderDashboard();
    await user.click(screen.getByRole('button', { name: 'Cleanup Report' }));

    await user.click(screen.getByRole('button', { name: 'Sort by last activity date.' }));

    expect(janitorNames()).toEqual(['charlie', 'bravo', 'alpha']);
  });

  /**
   * Verifies: only the active sort column shows an arrow, pointing up when ascending and down when descending.
   * Interacts with: the janitor sort headers and their Font Awesome icons.
   * Data: three reports; default sort, then Reason clicked once.
   */
  it('shows the sort arrow on the active column only', async () => {
    const { user } = await renderDashboard();
    await user.click(screen.getByRole('button', { name: 'Cleanup Report' }));
    const arrow = (name: string) =>
      screen.getByRole('button', { name }).querySelector('svg')?.getAttribute('data-icon') ?? null;

    expect(arrow('Sort by last activity date.')).toBe('sort-down');
    expect(arrow('Sort by cleanup reason.')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Sort by cleanup reason.' }));

    expect(arrow('Sort by cleanup reason.')).toBe('sort-up');
    expect(arrow('Sort by last activity date.')).toBeNull();
  });

  /**
   * Verifies: a janitor run that finds nothing shows no report table.
   * Interacts with: AdminService.cleanup.
   * Data: cleanup returns an empty list.
   */
  it('shows no report table when the janitor finds nothing', async () => {
    const { adminApi, user } = await renderDashboard([]);

    await user.click(screen.getByRole('button', { name: 'Cleanup Report' }));

    expect(adminApi.cleanup).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Sort by cleanup reason.' })).not.toBeInTheDocument();
  });
});
