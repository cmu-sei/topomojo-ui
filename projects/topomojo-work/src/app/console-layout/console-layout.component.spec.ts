// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from 'vitest';
import { ComponentFixture } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { fireEvent, screen } from '@testing-library/angular';
import { NEVER, of, Subject, throwError } from 'rxjs';
import { AlertModule } from 'ngx-bootstrap/alert';
import { ConsoleComponent, provideConsoleForge } from '@cmusei/console-forge';
import { ConsoleLayoutComponent } from './console-layout.component';
import { ConsoleSummary, VmOperationTypeEnum, VmOptions } from '../consoles-api.models';
import { ConsolesApiService } from '../consoles-api.service';
import { ErrorDivComponent } from '../utility/error-div/error-div.component';
import { SpinnerComponent } from '../utility/spinner/spinner.component';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { renderComponent } from '../test-utils/render-component';
import { activatedRouteStub } from '../test-utils/activated-route';
import { FakeConsoleComponent } from '../test-utils/fake-console';
import { stubPicoCssFetch } from '../test-utils/pico-css-fetch';

// Component state with no DOM or child-input equivalent: the power state
// before any console is mounted, what the component holds after it is
// destroyed (its view is gone, so only the fields can show it was not updated),
// and the Power On handler while no console is mounted to emit it.
type ConsoleLayoutTestAccess = {
  vmPowerState: () => string;
  handlePowerOnRequested: () => void;
  vmActivity: () => { kind: string; status: string } | undefined;
  errors: unknown[];
};

function testAccess(component: ConsoleLayoutComponent): ConsoleLayoutTestAccess {
  return component as unknown as ConsoleLayoutTestAccess;
}

const poweredOffSummary = {
  id: 'vm-1',
  isolationId: 'iso1',
  name: 'vm1',
  url: '',
  ticket: null,
  isRunning: false
};

const poweredOnSummary = {
  id: 'vm-1',
  isolationId: 'iso1',
  name: 'vm1',
  url: 'wss://host/console',
  ticket: 't1',
  isRunning: true
};

// Proxmox grants a vncproxy ticket even when the VM is stopped, so a URL alone does not mean "on"
const stoppedProxmoxSummary = {
  id: 'vm-1',
  isolationId: 'iso1',
  name: 'vm1',
  url: 'wss://pve1/api2/json/nodes/pve1/qemu/1/vncwebsocket?port=5901&vncticket=abc',
  ticket: 'abc',
  isRunning: false
};

const failedStartSummary = {
  ...poweredOffSummary,
  activity: { kind: 'starting', status: 'failed', message: 'Previous start failed.' }
} as ConsoleSummary;

const serverError = () => new HttpErrorResponse({ status: 500, statusText: 'Server Error', url: 'http://test-api/api/vm' });

describe('ConsoleLayoutComponent', () => {
  let api: { [K in 'ticket' | 'nets' | 'power' | 'redeem' | 'update']: Mock<ConsolesApiService[K]> };
  let route: ReturnType<typeof activatedRouteStub>;
  let fixture: ComponentFixture<ConsoleLayoutComponent>;
  let component: ConsoleLayoutComponent;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    api = {
      ticket: vi.fn<ConsolesApiService['ticket']>(),
      nets: vi.fn<ConsolesApiService['nets']>(() => of<VmOptions>({ iso: [], net: ['shared-network'] })),
      power: vi.fn<ConsolesApiService['power']>(() => of({})),
      redeem: vi.fn<ConsolesApiService['redeem']>(() => of({})),
      update: vi.fn<ConsolesApiService['update']>(() => of({})),
    } satisfies Pick<ConsolesApiService, 'ticket' | 'nets' | 'power' | 'redeem' | 'update'>;
    route = activatedRouteStub({ name: 'vm1', sessionId: 'iso1' });
    document.title = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Renders the layout over the fake console, then lets the first poll run. */
  async function createComponent() {
    const result = await renderComponent(ConsoleLayoutComponent, {
      declarations: [ErrorDivComponent, SpinnerComponent, CamelspacePipe],
      imports: [AlertModule, FakeConsoleComponent],
      providers: [
        { provide: ActivatedRoute, useValue: route.route },
        { provide: ConsolesApiService, useValue: api },
      ],
    });
    fixture = result.fixture;
    component = fixture.componentInstance;
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    return result;
  }

  /** The console the layout rendered, after a change-detection pass; undefined when none is mounted. */
  function fakeConsole(): FakeConsoleComponent | undefined {
    fixture.detectChanges();
    return fixture.debugElement.query(By.directive(FakeConsoleComponent))?.componentInstance;
  }

  function mountedConsole(): FakeConsoleComponent {
    const console = fakeConsole();
    if (!console) throw new Error('No console is mounted');
    return console;
  }

  function errorAlerts(): string[] {
    fixture.detectChanges();
    // The alert's text without its Close button.
    return screen.queryAllByRole('alert').map(a =>
      a.textContent!.replace(a.querySelector('button')?.textContent ?? '', '').trim());
  }

  /**
   * Verifies: a stopped VM's console gets no URL; once the VM reports running the URL is passed to the console,
   * which is connected, and polling continues until the console reports it is connected.
   * Interacts with: ConsolesApiService.ticket (stubbed), the fake console's config, vmPowerState, connect and connectionStatusChanged.
   * Data: a stopped Proxmox VM with a vncproxy ticket, then a running VM.
   */
  it('publishes a URL once the VM reports running, and stops polling only when connected', async () => {
    let current: unknown = stoppedProxmoxSummary;
    api.ticket.mockImplementation(() => of(current as ConsoleSummary));
    await createComponent();

    expect(mountedConsole().vmPowerState()).toBe('off');
    expect(mountedConsole().config().url).toBe('');
    expect(mountedConsole().connect).not.toHaveBeenCalled();

    current = poweredOnSummary;

    await vi.advanceTimersByTimeAsync(5000);

    expect(mountedConsole().vmPowerState()).toBe('on');
    expect(mountedConsole().config().url).toBe('wss://host/console');
    expect(mountedConsole().connect).toHaveBeenCalledExactlyOnceWith({
      autoFocusOnConnect: true,
      consoleClientType: 'vnc',
      credentials: { accessTicket: 't1' },
      url: 'wss://host/console'
    });

    // running but not connected keeps polling, so a fresh ticket drives the reconnect
    const callsBeforeRetry = api.ticket.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(api.ticket.mock.calls.length).toBeGreaterThan(callsBeforeRetry);

    mountedConsole().connectionStatusChanged.emit('connected');
    fixture.detectChanges();

    const callsAfterConnect = api.ticket.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(api.ticket.mock.calls.length).toBe(callsAfterConnect);
  });

  /**
   * Verifies: the page title names the VM and the console's ticket request carries the route's name and session.
   * Interacts with: ConsolesApiService.ticket (stubbed), the real Title service.
   * Data: route query name=vm1, sessionId=iso1.
   */
  it('requests the ticket for the routed VM and titles the page after it', async () => {
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();

    expect(api.ticket).toHaveBeenCalledExactlyOnceWith({ name: 'vm1', sessionId: 'iso1', token: undefined });
    expect(document.title).toBe('console: vm1');
  });

  /**
   * Verifies: a Power On request from the console is sent once while it is outstanding; a failed request
   * leaves the state unknown until the next poll reads the VM as off, with no activity.
   * Interacts with: the fake console's powerOnRequested output and vmPowerState/vmActivity inputs, ConsolesApiService.power.
   * Data: a powered-off VM; the start request fails with a 500.
   */
  it('blocks duplicate starts and permits retry after a failed request and a fresh off read', async () => {
    const start = new Subject<unknown>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    mountedConsole().powerOnRequested.emit();
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledExactlyOnceWith({ id: 'vm-1', type: VmOperationTypeEnum.start });
    start.error(serverError());
    expect(mountedConsole().vmPowerState()).toBe('unknown');
    await vi.advanceTimersByTimeAsync(5000);
    expect(mountedConsole().vmPowerState()).toBe('off');
    expect(mountedConsole().vmActivity()).toBeUndefined();
  });

  /**
   * Verifies: a handoff token is redeemed before the first ticket poll, and a reconnect request from the
   * console neither redeems it again nor replaces the mounted console.
   * Interacts with: ConsolesApiService.redeem/ticket (stubbed), the fake console's reconnectRequest output and disconnect.
   * Data: route query with token=handoff; redemption held open for 10 s.
   */
  it('waits for token redemption before polling and redeems only once on reconnect', async () => {
    const redemption = new Subject<unknown>();
    route.setQueryParams({ name: 'vm1', sessionId: 'iso1', token: 'handoff' });
    api.redeem.mockReturnValue(redemption);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.ticket).not.toHaveBeenCalled();
    redemption.next({});
    redemption.complete();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(api.redeem).toHaveBeenCalledExactlyOnceWith('handoff');
    expect(api.ticket).toHaveBeenCalledTimes(1);
    const initialConsole = mountedConsole();
    initialConsole.reconnectRequest.emit(initialConsole.config());
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(initialConsole.disconnect).toHaveBeenCalledTimes(1);
    expect(api.redeem).toHaveBeenCalledTimes(1);
    expect(mountedConsole()).toBe(initialConsole);
  });

  /**
   * Verifies: a reconnect keeps an outstanding Power On (no second request) and its original 120 s deadline,
   * after which the activity clears, an error is shown, and Power On can be requested again.
   * Interacts with: the fake console's powerOnRequested/reconnectRequest outputs and vmActivity input, ConsolesApiService.power, the error alert.
   * Data: a powered-off VM; the start request completes after the reconnect.
   */
  it('preserves an outstanding Power On and its original deadline across reconnects', async () => {
    const start = new Subject<unknown>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    mountedConsole().powerOnRequested.emit();
    await vi.advanceTimersByTimeAsync(10000);
    mountedConsole().reconnectRequest.emit(mountedConsole().config());
    await vi.advanceTimersByTimeAsync(0);
    expect(start.observed).toBe(true);
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledTimes(1);
    start.next({});
    start.complete();
    await vi.advanceTimersByTimeAsync(109999);
    expect(mountedConsole().vmActivity()?.kind).toBe('starting');
    await vi.advanceTimersByTimeAsync(1);
    expect(mountedConsole().vmActivity()).toBeUndefined();
    expect(errorAlerts()).toEqual(['Power on has not been confirmed.']);
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });

  /**
   * Verifies: when the start deadline passes while the VM still reports a start in progress, or its state is
   * unavailable, Power On stays blocked.
   * Interacts with: the fake console's powerOnRequested output and vmActivity/vmPowerState inputs, ConsolesApiService.power.
   * Data: a powered-off VM; after the request, polls report an active start, or a null state.
   */
  it.each([
    { outcome: 'active', patch: { activity: { kind: 'starting', status: 'active' } }, powerState: 'off', activity: { kind: 'starting', status: 'active' } },
    { outcome: 'unknown', patch: { state: null }, powerState: 'unknown', activity: undefined },
  ])('keeps Power On blocked after the deadline when state is $outcome', async ({ patch, powerState, activity }) => {
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    mountedConsole().powerOnRequested.emit();
    api.ticket.mockReturnValue(of({ ...poweredOffSummary, ...patch } as ConsoleSummary));
    await vi.advanceTimersByTimeAsync(120000);
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledTimes(1);
    expect(mountedConsole().vmActivity()).toEqual(activity);
    expect(mountedConsole().vmPowerState()).toBe(powerState);
    fixture.destroy();
  });

  /**
   * Verifies: a poll that began before the start request completed cannot settle the start with a failure;
   * a poll begun after it can, and Power On is then allowed again.
   * Interacts with: the fake console's powerOnRequested output and vmActivity input, ConsolesApiService.power/ticket.
   * Data: the second poll is held open past the start response and then reports a failure.
   */
  it('does not let a delayed poll begun before the PUT completed settle the start', async () => {
    const start = new Subject<unknown>();
    const stalePoll = new Subject<ConsoleSummary>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValueOnce(of(poweredOffSummary as ConsoleSummary)).mockReturnValueOnce(stalePoll);
    await createComponent();
    mountedConsole().powerOnRequested.emit();
    await vi.advanceTimersByTimeAsync(5000);
    start.next({});
    start.complete();
    stalePoll.next(failedStartSummary);
    stalePoll.complete();
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledTimes(1);
    expect(mountedConsole().vmActivity()?.status).toBe('active');
    api.ticket.mockReturnValue(of(failedStartSummary));
    await vi.advanceTimersByTimeAsync(5000);
    expect(mountedConsole().vmActivity()?.status).toBe('failed');
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });

  /**
   * Verifies: a failure that differs from the one before the start, or the same failure after a non-failed
   * read, settles the start, so Power On is allowed again.
   * Interacts with: the fake console's powerOnRequested output and vmActivity input, ConsolesApiService.power/ticket.
   * Data: an earlier failed start; then a new failure message, or an off read followed by the old failure.
   */
  it.each(['different failure', 'non-failed observation'])('accepts a new failure after a %s', async (transition) => {
    api.ticket.mockReturnValue(of(failedStartSummary));
    await createComponent();
    mountedConsole().powerOnRequested.emit();
    if (transition === 'non-failed observation') {
      api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
      await vi.advanceTimersByTimeAsync(5000);
      api.ticket.mockReturnValue(of(failedStartSummary));
    } else {
      api.ticket.mockReturnValue(of({
        ...failedStartSummary,
        activity: { kind: 'starting', status: 'failed', message: 'New start failed.' }
      } as ConsoleSummary));
    }
    await vi.advanceTimersByTimeAsync(5000);
    expect(mountedConsole().vmActivity()?.status).toBe('failed');
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });

  /**
   * Verifies: a running read clears the starting feedback, but while the start request is still open a later
   * off read does not allow a second request; once it completes, it does.
   * Interacts with: the fake console's powerOnRequested output, ConsolesApiService.power/ticket.
   * Data: off, then running, then off reads while the start request is held open.
   */
  it('keeps the request guard after running feedback clears local pending', async () => {
    const start = new Subject<unknown>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    mountedConsole().powerOnRequested.emit();
    api.ticket.mockReturnValue(of(poweredOnSummary as ConsoleSummary));
    await vi.advanceTimersByTimeAsync(5000);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await vi.advanceTimersByTimeAsync(5000);
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledTimes(1);
    start.next({});
    start.complete();
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });

  /**
   * Verifies: after navigating to another VM, the first VM's start request still runs to completion, but its
   * result (success or error) changes nothing for the new VM, whose own start keeps its own deadline.
   * Interacts with: route query params, the fake consoles' powerOnRequested output and vmActivity input, ConsolesApiService.power, the error alert.
   * Data: vm1 then vm2, both powered off; the first start finishes after the navigation.
   */
  it.each(['success', 'error'])('lets the old route request finish with %s without affecting a later attempt', async (outcome) => {
    const firstStart = new Subject<unknown>();
    const secondStart = new Subject<unknown>();
    api.power.mockReturnValueOnce(firstStart).mockReturnValueOnce(secondStart);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    mountedConsole().powerOnRequested.emit();
    await vi.advanceTimersByTimeAsync(10000);
    route.setQueryParams({ name: 'vm2', sessionId: 'iso2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(firstStart.observed).toBe(true);
    mountedConsole().powerOnRequested.emit();
    if (outcome === 'success') {
      firstStart.next({});
      firstStart.complete();
    } else {
      firstStart.error(serverError());
    }
    expect(firstStart.observed).toBe(false);
    expect(errorAlerts()).toEqual([]);
    secondStart.next({});
    secondStart.complete();
    await vi.advanceTimersByTimeAsync(110000);
    expect(mountedConsole().vmActivity()?.kind).toBe('starting');
    expect(errorAlerts()).toEqual([]);
    await vi.advanceTimersByTimeAsync(10000);
    expect(mountedConsole().vmActivity()).toBeUndefined();
    fixture.destroy();
  });

  /**
   * Verifies: a start request that finishes (success, error or its 30 s timeout) after the layout is destroyed
   * is still let finish and changes none of the destroyed layout's errors or activity.
   * Interacts with: the fake console's powerOnRequested output, ConsolesApiService.power, fixture.destroy().
   * Data: a powered-off VM; the start request is held open across destruction.
   */
  it.each(['success', 'error', 'timeout'])('lets Power On finish with %s after destruction without updating UI state', async (outcome) => {
    const start = new Subject<unknown>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    mountedConsole().powerOnRequested.emit();
    fixture.destroy();
    expect(start.observed).toBe(true);
    if (outcome === 'success') {
      start.next({});
      start.complete();
    } else if (outcome === 'error') {
      start.error(serverError());
    } else {
      await vi.advanceTimersByTimeAsync(29999);
      expect(start.observed).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(start.observed).toBe(false);
    await vi.advanceTimersByTimeAsync(120000);
    // The view is destroyed, so only the component's own state can show it was left alone.
    expect(testAccess(component).errors).toEqual([]);
    expect(testAccess(component).vmActivity()).toBeUndefined();
  });

  /**
   * Verifies: a start request that never answers times out after 30 s, the starting feedback clears once a
   * later poll reads the VM as off, and Power On can be requested again.
   * Interacts with: the fake console's powerOnRequested output and vmActivity input, ConsolesApiService.power.
   * Data: the start request never responds.
   */
  it('retains the HTTP timeout and permits retry after a fresh off observation', async () => {
    api.power.mockReturnValue(NEVER);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    mountedConsole().powerOnRequested.emit();
    await vi.advanceTimersByTimeAsync(35000);
    expect(mountedConsole().vmActivity()).toBeUndefined();
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledTimes(2);
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(30000);
  });

  /**
   * Verifies: a console URL without a VM name or session ID shows an error, no loading spinner and no ticket
   * request, still no spinner once the error is dismissed, and loads normally when a complete request arrives.
   * Interacts with: route query params, the real error alert's Close button, the spinner, ConsolesApiService.ticket.
   * Data: the name or the sessionId is empty, then both are given.
   */
  it.each(['name', 'sessionId'] as const)('does not show loading for a missing %s, even after error dismissal', async (missing) => {
    route.setQueryParams({ name: 'vm1', sessionId: 'iso1', [missing]: '' });
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    const { container } = await createComponent();
    expect(errorAlerts()).toEqual(['The console URL must include a VM name and session ID.']);
    expect(container.querySelector('app-spinner')).toBeNull();
    expect(screen.queryByText('Loading your console...')).not.toBeInTheDocument();
    expect(api.ticket).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(errorAlerts()).toEqual([]);
    expect(container.querySelector('app-spinner')).toBeNull();
    const ticket = new Subject<ConsoleSummary>();
    api.ticket.mockReturnValue(ticket);
    route.setQueryParams({ name: 'vm1', sessionId: 'iso1' });
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(container.querySelector('app-spinner')).not.toBeNull();
    expect(screen.getByText('Loading your console...')).toBeInTheDocument();
    ticket.next(poweredOffSummary as ConsoleSummary);
    ticket.complete();
    fixture.detectChanges();
    expect(container.querySelector('cf-console')).not.toBeNull();
    expect(container.querySelector('app-spinner')).toBeNull();
    fixture.destroy();
  });

  /**
   * Verifies: a reconnect request refreshes the ticket while the same console stays mounted, with no loading spinner.
   * Interacts with: the fake console's reconnectRequest output, ConsolesApiService.ticket.
   * Data: a running VM; the refreshed ticket is held open.
   */
  it('keeps the console mounted while a reconnect refresh waits for a ticket', async () => {
    const initialTicket = new Subject<ConsoleSummary>();
    const refreshedTicket = new Subject<ConsoleSummary>();
    api.ticket.mockReturnValueOnce(initialTicket).mockReturnValueOnce(refreshedTicket);
    const { container } = await createComponent();

    initialTicket.next(poweredOnSummary as ConsoleSummary);
    const initialConsole = fakeConsole();
    expect(initialConsole).toBeTruthy();

    initialConsole!.reconnectRequest.emit(initialConsole!.config());
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(api.ticket).toHaveBeenCalledTimes(2);
    expect(fakeConsole()).toBe(initialConsole);
    expect(container.querySelector('app-spinner')).toBeNull();

    refreshedTicket.next(poweredOnSummary as ConsoleSummary);
    fixture.destroy();
  });

  /**
   * Verifies: navigating to another VM unmounts the previous console at once, ignores the previous VM's late
   * ticket, and Power On then targets the new VM; after destruction polling stops.
   * Interacts with: route query params, the fake console's powerOnRequested output, ConsolesApiService.ticket/power.
   * Data: vm1's ticket arrives after the navigation to vm2.
   */
  it('cancels stale route requests and clears the previous VM before loading the next', async () => {
    const first = new Subject<ConsoleSummary>();
    const second = new Subject<ConsoleSummary>();
    api.ticket.mockReturnValueOnce(first).mockReturnValueOnce(second);
    await createComponent();
    route.setQueryParams({ name: 'vm2', sessionId: 'iso2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(fakeConsole()).toBeUndefined();
    first.next(poweredOffSummary as ConsoleSummary);
    // No console is mounted for the stale VM, and Power On while the new ticket is pending sends nothing.
    expect(fakeConsole()).toBeUndefined();
    testAccess(component).handlePowerOnRequested();
    expect(api.power).not.toHaveBeenCalled();
    first.complete();
    second.next({ ...poweredOffSummary, id: 'vm2' } as ConsoleSummary);
    second.complete();
    mountedConsole().powerOnRequested.emit();
    expect(api.power).toHaveBeenCalledExactlyOnceWith({ id: 'vm2', type: VmOperationTypeEnum.start });
    fixture.destroy();
    const calls = api.ticket.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.ticket.mock.calls.length).toBe(calls);
  });

  /**
   * Verifies: a ticket request still waiting is not restarted by the 5 s poll.
   * Interacts with: ConsolesApiService.ticket.
   * Data: the ticket request never answers.
   */
  it('does not cancel a slow ticket request every five seconds', async () => {
    api.ticket.mockReturnValue(NEVER);
    await createComponent();
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.ticket).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  /**
   * Verifies: a 401 or 403 from the ticket request stops polling, shows the error, leaves the power state
   * unknown (no console, so no Power On) and sends no power request.
   * Interacts with: ConsolesApiService.ticket (fails), the error alert.
   * Data: the ticket request fails with the status.
   */
  it.each([401, 403])('stops automatic polling on %s without showing off', async (status) => {
    api.ticket.mockReturnValue(throwError(() => new HttpErrorResponse({ status, statusText: 'Denied', url: 'http://test-api/api/vm-console/vm1%23iso1' })));
    await createComponent();
    await vi.advanceTimersByTimeAsync(15000);
    expect(api.ticket).toHaveBeenCalledTimes(1);
    expect(errorAlerts()).toEqual([`Http failure response for http://test-api/api/vm-console/vm1%23iso1: ${status} Denied`]);
    expect(fakeConsole()).toBeUndefined();
    expect(testAccess(component).vmPowerState()).toBe('unknown');
    expect(api.power).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a console handshake that does not finish in 30 s is abandoned (error shown, console
   * disconnected) and the next poll's ticket starts a new one.
   * Interacts with: the fake console's connect (never settles) and disconnect, ConsolesApiService.ticket, the error alert.
   * Data: a running VM.
   */
  it('times out a handshake and retries on the next poll', async () => {
    api.ticket.mockReturnValue(of(poweredOnSummary as ConsoleSummary));
    await createComponent();
    await vi.advanceTimersByTimeAsync(10000);
    expect(mountedConsole().connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20000);
    fixture.detectChanges();
    expect(errorAlerts()).toEqual(['The console connection timed out. Retrying.']);
    expect(mountedConsole().disconnect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(mountedConsole().connect.mock.calls.length).toBeGreaterThan(1);
    fixture.destroy();
  });

  /**
   * Verifies: a connection failure the console reports, or a rejected connect, shows its error and the next
   * poll's ticket starts a new connection; once the console reports it is connected, the error clears.
   * Interacts with: the fake console's connectFailed and connectionStatusChanged outputs and connect, the error alert.
   * Data: a running VM; the console reports a refused connection, then the retry's connect rejects.
   */
  it('shows a failed connection and retries it on the next poll until connected', async () => {
    api.ticket.mockReturnValue(of(poweredOnSummary as ConsoleSummary));
    await createComponent();
    const console = mountedConsole();
    expect(console.connect).toHaveBeenCalledTimes(1);

    console.connectFailed.emit(new Error('Connection refused'));
    expect(errorAlerts()).toEqual(['Connection refused']);

    console.connect.mockRejectedValueOnce(new Error('Handshake failed'));
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    expect(console.connect).toHaveBeenCalledTimes(2);
    expect(errorAlerts()).toEqual(['Handshake failed']);

    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(console.connect).toHaveBeenCalledTimes(3);
    console.connectionStatusChanged.emit('connected');
    expect(errorAlerts()).toEqual([]);
    fixture.destroy();
  });

  /**
   * Verifies: the console gets the session's networks, sorted, with three NICs and no connections.
   * Interacts with: ConsolesApiService.nets (stubbed), the fake console's networkConfig input.
   * Data: the session iso1 has networks "lan" and "dmz".
   */
  it('passes the session networks to the console', async () => {
    api.nets.mockReturnValue(of<VmOptions>({ iso: [], net: ['lan', 'dmz'] }));
    api.ticket.mockReturnValue(of(poweredOnSummary as ConsoleSummary));
    await createComponent();
    expect(api.nets).toHaveBeenCalledExactlyOnceWith('iso1');
    expect(mountedConsole().networkConfig()).toEqual({ networks: ['dmz', 'lan'], nics: ['NIC1', 'NIC2', 'NIC3'], currentConnections: {} });
  });

  /**
   * Verifies: a network connection request from the console changes the VM's NIC by its index and records the
   * connection; a failed change removes the NIC's connection.
   * Interacts with: the fake console's networkConnectionRequested output and networkConfig input, ConsolesApiService.update.
   * Data: NIC2 to "lan" succeeds; then NIC2 to "dmz" fails.
   */
  it('connects a NIC to a network and forgets it when the change fails', async () => {
    api.nets.mockReturnValue(of<VmOptions>({ iso: [], net: ['lan', 'dmz'] }));
    api.ticket.mockReturnValue(of(poweredOnSummary as ConsoleSummary));
    await createComponent();

    mountedConsole().networkConnectionRequested.emit({ network: 'lan', nic: 'NIC2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(api.update).toHaveBeenCalledExactlyOnceWith('vm-1', { key: 'net', value: 'lan:1' });
    expect(mountedConsole().networkConfig()?.currentConnections).toEqual({ NIC2: 'lan' });

    api.update.mockReturnValue(throwError(() => serverError()));
    mountedConsole().networkConnectionRequested.emit({ network: 'dmz', nic: 'NIC2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(api.update).toHaveBeenLastCalledWith('vm-1', { key: 'net', value: 'dmz:1' });
    expect(mountedConsole().networkConfig()?.currentConnections).toEqual({});
  });

  /**
   * Verifies: a disconnect request for every NIC sends one change per connected NIC, by index; a request for
   * one NIC sends an empty network value (current behavior).
   * Interacts with: the fake console's networkConnectionRequested/networkDisconnectRequested outputs, ConsolesApiService.update.
   * Data: NIC1 and NIC3 connected; disconnect all, then disconnect NIC1.
   */
  it('disconnects every connected NIC by index, and sends an empty value to disconnect one NIC (current behavior)', async () => {
    api.ticket.mockReturnValue(of(poweredOnSummary as ConsoleSummary));
    await createComponent();
    mountedConsole().networkConnectionRequested.emit({ network: 'shared-network', nic: 'NIC1' });
    mountedConsole().networkConnectionRequested.emit({ network: 'shared-network', nic: 'NIC3' });
    await vi.advanceTimersByTimeAsync(0);
    api.update.mockClear();

    mountedConsole().networkDisconnectRequested.emit(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.update.mock.calls).toEqual([
      ['vm-1', { key: 'net', value: ':0' }],
      ['vm-1', { key: 'net', value: ':2' }],
    ]);

    api.update.mockClear();
    mountedConsole().networkDisconnectRequested.emit({ nic: 'NIC1' });
    await vi.advanceTimersByTimeAsync(0);
    // Current behavior.
    expect(api.update).toHaveBeenCalledExactlyOnceWith('vm-1', { key: 'net', value: '' });
  });

  describe('with the real Console Forge', () => {
    let connect: MockInstance<ConsoleComponent['connect']>;

    beforeEach(() => {
      stubPicoCssFetch();
      connect = vi.spyOn(ConsoleComponent.prototype, 'connect').mockReturnValue(new Promise<void>(() => {}));
    });

    async function createWithForge() {
      const result = await renderComponent(ConsoleLayoutComponent, {
        declarations: [ErrorDivComponent, SpinnerComponent, CamelspacePipe],
        imports: [AlertModule, ConsoleComponent],
        providers: [
          provideConsoleForge({ disabledFeatures: { networkDisconnection: true } }),
          { provide: ActivatedRoute, useValue: route.route },
          { provide: ConsolesApiService, useValue: api },
        ],
      });
      fixture = result.fixture;
      component = fixture.componentInstance;
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      return result;
    }

    function forgeConsole(): ConsoleComponent {
      fixture.detectChanges();
      return fixture.debugElement.query(By.directive(ConsoleComponent)).componentInstance;
    }

    function statusRoot(): ShadowRoot {
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('cf-console-status').shadowRoot as ShadowRoot;
    }

    /**
     * Verifies: Console Forge shows migration progress with no Power On button and no connection attempt;
     * once the console reports it is connected, the power state is on.
     * Interacts with: the real ConsoleComponent and its status overlay, its connectionStatusChanged output.
     * Data: a stopped VM reporting an active migration.
     */
    it('renders real Forge migration feedback and suppresses Power On and connection', async () => {
      api.ticket.mockReturnValue(of({
        ...stoppedProxmoxSummary, state: 'off', activity: { kind: 'migrating', status: 'active' }
      } as ConsoleSummary));
      await createWithForge();
      const status = statusRoot();
      expect(status.textContent).toContain('Migrating VM');
      expect(status.querySelector('button')).toBeNull();
      expect(status.querySelector('progress')?.getAttribute('aria-label')).toContain('Migrating VM');
      expect(connect).not.toHaveBeenCalled();
      forgeConsole().connectionStatusChanged.emit('connected');
      expect(forgeConsole().vmPowerState()).toBe('on');
    });

    /**
     * Verifies: clicking Console Forge's Power On button starts the VM and shows starting feedback with no
     * button; repeated old failures keep the start pending while it is retried.
     * Interacts with: the real ConsoleComponent's Power On button and powerOnRequested output, ConsolesApiService.power.
     * Data: every poll reports the same earlier failed start.
     */
    it('shows starting feedback and rejects repeated old failures while retrying', async () => {
      const start = new Subject<unknown>();
      api.power.mockReturnValue(start);
      api.ticket.mockReturnValue(of(failedStartSummary));
      await createWithForge();
      fireEvent.click(statusRoot().querySelector('button[aria-label="Power on this machine"]')!);
      expect(api.power).toHaveBeenCalledExactlyOnceWith({ id: 'vm-1', type: VmOperationTypeEnum.start });
      const status = statusRoot();
      expect(status.textContent).toContain('Starting VM');
      expect(status.querySelector('button')).toBeNull();
      await vi.advanceTimersByTimeAsync(5000);
      forgeConsole().powerOnRequested.emit();
      expect(api.power).toHaveBeenCalledTimes(1);
      start.next({});
      start.complete();
      await vi.advanceTimersByTimeAsync(5000);
      forgeConsole().powerOnRequested.emit();
      expect(api.power).toHaveBeenCalledTimes(1);
      expect(forgeConsole().vmActivity()?.status).toBe('active');
      fixture.destroy();
    });

    /**
     * Verifies: a null state is unknown rather than off, and a suspended VM shows "VM suspended" with no Power On button.
     * Interacts with: the real ConsoleComponent's vmPowerState input and status overlay, ConsolesApiService.ticket.
     * Data: a VM with state null, then state suspended.
     */
    it('distinguishes unavailable and suspended state from off', async () => {
      api.ticket.mockReturnValue(of({ ...poweredOffSummary, state: null } as ConsoleSummary));
      await createWithForge();
      expect(forgeConsole().vmPowerState()).toBe('unknown');
      api.ticket.mockReturnValue(of({ ...poweredOffSummary, state: 'suspended' } as ConsoleSummary));
      await vi.advanceTimersByTimeAsync(5000);
      fixture.detectChanges();
      expect(forgeConsole().vmPowerState()).toBe('suspended');
      const status = statusRoot();
      expect(status.textContent).toContain('VM suspended');
      expect(status.querySelector('button')).toBeNull();
    });
  });
});
