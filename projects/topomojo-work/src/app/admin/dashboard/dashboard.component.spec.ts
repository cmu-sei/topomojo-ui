// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { formatDate } from '@angular/common';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of } from 'rxjs';
import { AdminService } from '../../api/admin.service';
import { CachedConnection, JanitorReport } from '../../api/gen/models';
import { ApiStub } from '../../test-utils/api-stub';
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

describe('DashboardComponent', () => {
  // Connections load through debounceTime(500) and a 60 s interval, which
  // rxjs schedules with setInterval and measures with Date.now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderDashboard(janitor: JanitorReport[] = reports) {
    const adminApi = {
      listConnections: vi.fn(() => of(connections)),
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
