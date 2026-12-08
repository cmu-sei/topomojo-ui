// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, of, throwError } from 'rxjs';
import { Vm, VmStateEnum } from '../../api/gen/models';
import { VmService } from '../../api/vm.service';
import { ApiStub } from '../../test-utils/api-stub';
import { renderComponent } from '../../test-utils/render-component';
import { captureUnhandledRxErrors, flush } from '../../test-utils/unhandled-rx-errors';
import { ClipspanComponent } from '../../utility/clipspan/clipspan.component';
import { VmBrowserComponent } from './vm-browser.component';

const machines = (): Vm[] => [
  { id: 'vm-3', name: 'win10', groupName: 'gamespace: Pivot#gs-1', state: VmStateEnum.off, host: 'esx2.lab.local' },
  { id: 'vm-1', name: 'Kali', groupName: 'workspace: Red Team#ws-1', state: VmStateEnum.running, host: 'esx1.lab.local' },
  { id: 'vm-2', name: 'ghost', groupName: '__orphaned#lost-1', state: VmStateEnum.suspended },
  { id: 'vm-4', name: 'loose' },
];

describe('VmBrowserComponent', () => {
  // The list loads through debounceTime(300), which rxjs schedules with
  // setInterval and measures with Date.now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderVms(reply: () => Observable<Vm[]> = () => of(machines())) {
    const vmApi = {
      list: vi.fn((_filter: string) => reply()),
    } satisfies ApiStub<VmService>;
    const result = await renderComponent(VmBrowserComponent, {
      declarations: [ClipspanComponent],
      imports: [FontAwesomeModule],
      providers: [{ provide: VmService, useValue: vmApi }],
    });
    await settle(result.fixture);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    return { ...result, vmApi, user };
  }

  async function settle(fixture: { detectChanges: () => void }) {
    await vi.advanceTimersByTimeAsync(300);
    fixture.detectChanges();
  }

  function rows(container: Element): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>('.row.mb-1'));
  }

  function names(container: Element): string[] {
    return rows(container).map((r) => r.querySelector('.text-break')?.textContent?.trim() ?? '');
  }

  function row(container: Element, name: string): HTMLElement {
    return rows(container).find((r) => r.querySelector('.text-break')?.textContent?.trim() === name) as HTMLElement;
  }

  /**
   * Verifies: every VM the API reports is listed by name, A to Z ignoring case.
   * Interacts with: VmService.list.
   * Data: four VMs.
   */
  it('lists the machines by name', async () => {
    const { vmApi, container } = await renderVms();

    expect(vmApi.list).toHaveBeenCalledWith('');
    expect(names(container)).toEqual(['ghost', 'Kali', 'loose', 'win10']);
  });

  /**
   * Verifies: a workspace VM links to its workspace and a gamespace VM to its gamespace, each with the id.
   * Interacts with: the group name parser, the real router links, real ClipspanComponent.
   * Data: "workspace: Red Team#ws-1" and "gamespace: Pivot#gs-1".
   */
  it('links workspace and gamespace machines to their group', async () => {
    const { container } = await renderVms();

    expect(within(row(container, 'Kali')).getByRole('link', { name: 'Red Team' })).toHaveAttribute('href', '/topo/ws-1');
    expect(within(row(container, 'Kali')).getByText('ws-1')).toBeInTheDocument();
    expect(within(row(container, 'win10')).getByRole('link', { name: 'Pivot' })).toHaveAttribute('href', '/mojo/gs-1');
    expect(within(row(container, 'win10')).getByText('gs-1')).toBeInTheDocument();
  });

  /**
   * Verifies: an orphaned VM and a VM with no group show as Orphaned with no link.
   * Interacts with: the group name parser.
   * Data: "__orphaned#lost-1" and no group name.
   */
  it('marks orphaned and ungrouped machines as orphaned', async () => {
    const { container } = await renderVms();

    for (const name of ['ghost', 'loose']) {
      expect(within(row(container, name)).getByText('Orphaned')).toHaveClass('text-warning');
      expect(within(row(container, name)).queryByRole('link')).not.toBeInTheDocument();
    }
    expect(within(row(container, 'ghost')).getByText('lost-1')).toBeInTheDocument();
  });

  /**
   * Verifies: group names that are not "workspace: " or "gamespace: " pairs show as orphaned.
   * Interacts with: the group name parser.
   * Data: "no-hash-group" and "other: thing#id-9".
   */
  it('shows unrecognized group names as orphaned', async () => {
    const { container } = await renderVms(() => of([
      { id: 'vm-a', name: 'a', groupName: 'no-hash-group' },
      { id: 'vm-b', name: 'b', groupName: 'other: thing#id-9' },
    ]));

    expect(within(row(container, 'a')).getByText('Orphaned')).toBeInTheDocument();
    expect(within(row(container, 'b')).getByText('Orphaned')).toBeInTheDocument();
    expect(within(row(container, 'b')).getByText('id-9')).toBeInTheDocument();
  });

  /**
   * Verifies: each power state is colored, a missing state reads unknown, and the host shows its short name
   * (unknown when missing).
   * Interacts with: the state and host columns.
   * Data: running, off, suspended and no state; hosts esx1.lab.local, esx2.lab.local and none.
   */
  it('shows the power state and short host name', async () => {
    const { container } = await renderVms();

    expect(within(row(container, 'Kali')).getByText('running')).toHaveClass('text-success');
    expect(within(row(container, 'win10')).getByText('off')).toHaveClass('text-muted');
    expect(within(row(container, 'ghost')).getByText('suspended')).toHaveClass('text-warning');
    expect(within(row(container, 'loose')).getAllByText('unknown')).toHaveLength(2);
    expect(within(row(container, 'Kali')).getByText('esx1')).toBeInTheDocument();
  });

  /**
   * Verifies: the search narrows the list by name, group, host, short host or id, ignoring case, and asks
   * the API again for each search.
   * Interacts with: the search box, VmService.list.
   * Data: one row per kind of term.
   */
  it.each([
    ['kAlI', ['Kali']],
    ['pivot', ['win10']],
    ['esx2.lab', ['win10']],
    ['ESX1', ['Kali']],
    ['vm-2', ['ghost']],
  ])('narrows the list with the search "%s"', async (term, expected) => {
    const { fixture, vmApi, user, container } = await renderVms();

    await user.type(screen.getByRole('searchbox', { name: 'Search machines' }), term);
    await settle(fixture);

    expect(names(container)).toEqual(expected);
    expect(vmApi.list).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: each sort header orders the rows ascending, and a second click reverses them, with ties
   * still ordered by id.
   * Interacts with: the sort headers.
   * Data: four VMs; one row per header with its ascending and descending orders.
   */
  it.each([
    ['Sort by gamespace or group.', ['loose', 'ghost', 'win10', 'Kali'], ['Kali', 'win10', 'ghost', 'loose']],
    ['Sort by VM power state.', ['loose', 'win10', 'Kali', 'ghost'], ['ghost', 'Kali', 'win10', 'loose']],
    ['Sort by hypervisor host.', ['ghost', 'loose', 'Kali', 'win10'], ['win10', 'Kali', 'ghost', 'loose']],
  ])('sorts with "%s"', async (header, ascending, descending) => {
    const { user, container } = await renderVms();

    await user.click(screen.getByRole('button', { name: header }));
    expect(names(container)).toEqual(ascending);

    await user.click(screen.getByRole('button', { name: header }));
    expect(names(container)).toEqual(descending);
  });

  /**
   * Verifies: the name header reverses the default A to Z order.
   * Interacts with: the name sort header.
   * Data: four VMs.
   */
  it('reverses the name order', async () => {
    const { user, container } = await renderVms();

    await user.click(screen.getByRole('button', { name: 'Sort by VM name.' }));

    expect(names(container)).toEqual(['win10', 'loose', 'Kali', 'ghost']);
  });

  /**
   * Verifies: the "limited to 100" warning shows when exactly 100 machines are listed and not for 101,
   * although the list is not limited (current behavior).
   * Interacts with: VmService.list.
   * Data: 100 VMs, then a fresh render with 101.
   */
  it.each([
    [100, true],
    [101, false],
  ])('shows the limited-to-100 warning for %s machines: %s (current behavior)', async (count, shown) => {
    const many = Array.from({ length: count }, (_, i) => ({ id: `vm-${i}`, name: `vm-${String(i).padStart(3, '0')}` }));
    const { container } = await renderVms(() => of(many));

    expect(rows(container)).toHaveLength(count);
    // Current behavior; see the defects list.
    expect(!!screen.queryByText(/Results limited to 100/)).toBe(shown);
  });

  /**
   * Verifies: a failed load reaches only Angular's default error handler (a console.error) and escapes
   * unhandled, and ends the list stream, so a later search asks the API nothing (current behavior).
   * Interacts with: VmService.list (fails), console.error (spied), captureUnhandledRxErrors, the search box.
   * Data: a 500 on the first load.
   */
  it('stops loading after a failed request (current behavior)', async () => {
    const errors = captureUnhandledRxErrors();
    const logged: unknown[][] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { logged.push(args); });
    const failure = new HttpErrorResponse({ status: 500 });
    const { fixture, vmApi, user, container } = await renderVms(() => throwError(() => failure));
    await flush();

    await user.type(screen.getByRole('searchbox', { name: 'Search machines' }), 'k');
    await settle(fixture);

    // Current behavior; see the defects list.
    expect(logged).toEqual([['ERROR', failure]]);
    expect(errors).toEqual([failure]);
    expect(vmApi.list).toHaveBeenCalledTimes(1);
    expect(rows(container)).toEqual([]);
  });
});
