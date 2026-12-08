// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject, NEVER, of, Subject, throwError } from 'rxjs';
import { ConsoleComponent, provideConsoleForge } from '@cmusei/console-forge';
import { ConsoleLayoutComponent } from './console-layout.component';
import { ConsoleSummary, VmOperationTypeEnum } from '../consoles-api.models';
import { ConsolesApiService } from '../consoles-api.service';

type ConsoleLayoutTestAccess = {
  vmPowerState: () => string;
  consoleConfig: () => { url: string } | undefined;
  handlePowerOnRequested: () => void;
  handleReconnectRequest: () => Promise<void>;
  handleConnectionStatusChanged: (status?: string) => void;
  vmActivity: () => { kind: string; status: string } | undefined;
  errors: any[];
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

describe('ConsoleLayoutComponent', () => {
  let component: ConsoleLayoutComponent;
  let fixture: ComponentFixture<ConsoleLayoutComponent>;
  let api: { [K in 'ticket' | 'nets' | 'power' | 'redeem']: Mock<ConsolesApiService[K]> };
  let params: BehaviorSubject<{ name: string; sessionId: string; token?: string }>;
  let connect: Mock;

  beforeEach(async () => {
    vi.useFakeTimers();
    api = {
      ticket: vi.fn<ConsolesApiService['ticket']>(),
      nets: vi.fn<ConsolesApiService['nets']>(),
      power: vi.fn<ConsolesApiService['power']>(),
      redeem: vi.fn<ConsolesApiService['redeem']>(),
    };
    api.nets.mockReturnValue(of({ iso: [], net: ['shared-network'] }));
    api.power.mockReturnValue(of({}));
    api.redeem.mockReturnValue(of({}));
    params = new BehaviorSubject({ name: 'vm1', sessionId: 'iso1' });
    connect = vi.spyOn(ConsoleComponent.prototype, 'connect').mockReturnValue(new Promise<void>(() => {})) as unknown as Mock;

    await TestBed.configureTestingModule({
      declarations: [ConsoleLayoutComponent],
      imports: [ConsoleComponent],
      providers: [
        provideConsoleForge({ disabledFeatures: { networkDisconnection: true } }),
        { provide: ActivatedRoute, useValue: { queryParams: params } },
        { provide: ConsolesApiService, useValue: api },
        { provide: Title, useValue: { setTitle: vi.fn() } }
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function createComponent() {
    fixture = TestBed.createComponent(ConsoleLayoutComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
  }

  it('publishes a URL once the VM reports running, and stops polling only when connected', async () => {
    let current: unknown = stoppedProxmoxSummary;
    api.ticket.mockImplementation(() => of(current as ConsoleSummary));
    await createComponent();

    expect(testAccess(component).vmPowerState()).toBe('off');
    expect(testAccess(component).consoleConfig()!.url).toBe('');
    expect(connect).not.toHaveBeenCalled();

    current = poweredOnSummary;

    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();

    expect(testAccess(component).vmPowerState()).toBe('on');
    expect(testAccess(component).consoleConfig()!.url).toBe('wss://host/console');

    // running but not connected keeps polling, so a fresh ticket drives the reconnect
    const callsBeforeRetry = api.ticket.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(api.ticket.mock.calls.length).toBeGreaterThan(callsBeforeRetry);

    testAccess(component).handleConnectionStatusChanged('connected');
    fixture.detectChanges();

    const callsAfterConnect = api.ticket.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(api.ticket.mock.calls.length).toBe(callsAfterConnect);
  });

  it('renders real Forge migration feedback and suppresses Power On and connection', async () => {
    api.ticket.mockReturnValue(of({
      ...stoppedProxmoxSummary, state: 'off', activity: { kind: 'migrating', status: 'active' }
    } as ConsoleSummary));
    await createComponent();
    const status = fixture.nativeElement.querySelector('cf-console-status').shadowRoot as ShadowRoot;
    expect(status.textContent).toContain('Migrating VM');
    expect(status.querySelector('button')).toBeNull();
    expect(status.querySelector('progress')?.getAttribute('aria-label')).toContain('Migrating VM');
    expect(connect).not.toHaveBeenCalled();
    testAccess(component).handleConnectionStatusChanged('connected');
    expect(testAccess(component).vmPowerState()).toBe('on');
  });

  it('blocks duplicate starts and permits retry after a failed request and a fresh off read', async () => {
    const start = new Subject<unknown>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    testAccess(component).handlePowerOnRequested();
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledExactlyOnceWith({ id: 'vm-1', type: VmOperationTypeEnum.start });
    start.error({ status: 500 });
    fixture.detectChanges();
    expect(testAccess(component).vmPowerState()).toBe('unknown');
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(testAccess(component).vmPowerState()).toBe('off');
    expect(testAccess(component).vmActivity()).toBeUndefined();
  });

  it('waits for token redemption before polling and redeems only once on reconnect', async () => {
    const redemption = new Subject<unknown>();
    params.next({ name: 'vm1', sessionId: 'iso1', token: 'handoff' });
    api.redeem.mockReturnValue(redemption);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.ticket).not.toHaveBeenCalled();
    redemption.next({});
    redemption.complete();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(api.ticket).toHaveBeenCalledTimes(1);
    // Exercise the actual Angular output.
    const consoleElement = fixture.debugElement.children.find(child => child.componentInstance instanceof ConsoleComponent);
    const initialConsole = consoleElement?.componentInstance;
    consoleElement?.componentInstance.reconnectRequest.emit({});
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(api.redeem).toHaveBeenCalledTimes(1);
    expect(fixture.debugElement.children.find(child => child.componentInstance instanceof ConsoleComponent)?.componentInstance)
      .toBe(initialConsole);
  });

  it('preserves an outstanding Power On and its original deadline across reconnects', async () => {
    const start = new Subject<unknown>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    testAccess(component).handlePowerOnRequested();
    await vi.advanceTimersByTimeAsync(10000);
    void testAccess(component).handleReconnectRequest();
    await vi.advanceTimersByTimeAsync(0);
    expect(start.observed).toBe(true);
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledTimes(1);
    start.next({});
    start.complete();
    await vi.advanceTimersByTimeAsync(109999);
    expect(testAccess(component).vmActivity()?.kind).toBe('starting');
    await vi.advanceTimersByTimeAsync(1);
    expect(testAccess(component).vmActivity()).toBeUndefined();
    expect(testAccess(component).errors[0].message).toContain('not been confirmed');
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });

  for (const outcome of ['active', 'unknown']) {
    it(`keeps Power On blocked after the deadline when state is ${outcome}`, async () => {
      api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
      await createComponent();
      testAccess(component).handlePowerOnRequested();
      api.ticket.mockReturnValue(of({
        ...poweredOffSummary,
        ...(outcome === 'active'
          ? { activity: { kind: 'starting', status: 'active' } }
          : { state: null })
      } as ConsoleSummary));
      await vi.advanceTimersByTimeAsync(120000);
      testAccess(component).handlePowerOnRequested();
      expect(api.power).toHaveBeenCalledTimes(1);
      if (outcome === 'active')
        expect(testAccess(component).vmActivity()).toEqual({ kind: 'starting', status: 'active' });
      else
        expect(testAccess(component).vmPowerState()).toBe('unknown');
      fixture.destroy();
    });
  }

  it('shows starting feedback and rejects repeated old failures while retrying', async () => {
    const start = new Subject<unknown>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValue(of(failedStartSummary));
    await createComponent();
    testAccess(component).handlePowerOnRequested();
    fixture.detectChanges();
    const status = fixture.nativeElement.querySelector('cf-console-status').shadowRoot as ShadowRoot;
    expect(status.textContent).toContain('Starting VM');
    expect(status.querySelector('button')).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledTimes(1);
    start.next({});
    start.complete();
    await vi.advanceTimersByTimeAsync(5000);
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledTimes(1);
    expect(testAccess(component).vmActivity()?.status).toBe('active');
    fixture.destroy();
  });

  it('does not let a delayed poll begun before the PUT completed settle the start', async () => {
    const start = new Subject<unknown>();
    const stalePoll = new Subject<ConsoleSummary>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValueOnce(of(poweredOffSummary as ConsoleSummary)).mockReturnValueOnce(stalePoll);
    await createComponent();
    testAccess(component).handlePowerOnRequested();
    await vi.advanceTimersByTimeAsync(5000);
    start.next({});
    start.complete();
    stalePoll.next(failedStartSummary);
    stalePoll.complete();
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledTimes(1);
    expect(testAccess(component).vmActivity()?.status).toBe('active');
    api.ticket.mockReturnValue(of(failedStartSummary));
    await vi.advanceTimersByTimeAsync(5000);
    expect(testAccess(component).vmActivity()?.status).toBe('failed');
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });

  for (const transition of ['different failure', 'non-failed observation']) {
    it(`accepts a new failure after a ${transition}`, async () => {
      api.ticket.mockReturnValue(of(failedStartSummary));
      await createComponent();
      testAccess(component).handlePowerOnRequested();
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
      expect(testAccess(component).vmActivity()?.status).toBe('failed');
      testAccess(component).handlePowerOnRequested();
      expect(api.power).toHaveBeenCalledTimes(2);
      fixture.destroy();
    });
  }

  it('keeps the request guard after running feedback clears local pending', async () => {
    const start = new Subject<unknown>();
    api.power.mockReturnValue(start);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    testAccess(component).handlePowerOnRequested();
    api.ticket.mockReturnValue(of(poweredOnSummary as ConsoleSummary));
    await vi.advanceTimersByTimeAsync(5000);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await vi.advanceTimersByTimeAsync(5000);
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledTimes(1);
    start.next({});
    start.complete();
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });

  for (const outcome of ['success', 'error']) {
    it(`lets the old route request finish with ${outcome} without affecting a later attempt`, async () => {
      const firstStart = new Subject<unknown>();
      const secondStart = new Subject<unknown>();
      api.power.mockReturnValueOnce(firstStart).mockReturnValueOnce(secondStart);
      api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
      await createComponent();
      testAccess(component).handlePowerOnRequested();
      await vi.advanceTimersByTimeAsync(10000);
      params.next({ name: 'vm2', sessionId: 'iso2' });
      await vi.advanceTimersByTimeAsync(0);
      expect(firstStart.observed).toBe(true);
      testAccess(component).handlePowerOnRequested();
      if (outcome === 'success') {
        firstStart.next({});
        firstStart.complete();
      } else {
        firstStart.error({ status: 500 });
      }
      expect(firstStart.observed).toBe(false);
      expect(testAccess(component).errors).toEqual([]);
      secondStart.next({});
      secondStart.complete();
      await vi.advanceTimersByTimeAsync(110000);
      expect(testAccess(component).vmActivity()?.kind).toBe('starting');
      expect(testAccess(component).errors).toEqual([]);
      await vi.advanceTimersByTimeAsync(10000);
      expect(testAccess(component).vmActivity()).toBeUndefined();
      fixture.destroy();
    });
  }

  for (const outcome of ['success', 'error', 'timeout']) {
    it(`lets Power On finish with ${outcome} after destruction without updating UI state`, async () => {
      const start = new Subject<unknown>();
      api.power.mockReturnValue(start);
      api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
      await createComponent();
      testAccess(component).handlePowerOnRequested();
      fixture.destroy();
      expect(start.observed).toBe(true);
      if (outcome === 'success') {
        start.next({});
        start.complete();
      } else if (outcome === 'error') {
        start.error({ status: 500 });
      } else {
        await vi.advanceTimersByTimeAsync(29999);
        expect(start.observed).toBe(true);
        await vi.advanceTimersByTimeAsync(1);
      }
      expect(start.observed).toBe(false);
      await vi.advanceTimersByTimeAsync(120000);
      expect(testAccess(component).errors).toEqual([]);
      expect(testAccess(component).vmActivity()).toBeUndefined();
    });
  }

  it('retains the HTTP timeout and permits retry after a fresh off observation', async () => {
    api.power.mockReturnValue(NEVER);
    api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
    await createComponent();
    testAccess(component).handlePowerOnRequested();
    await vi.advanceTimersByTimeAsync(35000);
    expect(testAccess(component).vmActivity()).toBeUndefined();
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledTimes(2);
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(30000);
  });

  for (const missing of ['name', 'sessionId'] as const) {
    it(`does not show loading for a missing ${missing}, even after error dismissal`, async () => {
      params.next({ name: 'vm1', sessionId: 'iso1', [missing]: '' });
      api.ticket.mockReturnValue(of(poweredOffSummary as ConsoleSummary));
      await createComponent();
      expect(testAccess(component).errors[0].message).toContain('VM name and session ID');
      expect(fixture.nativeElement.querySelector('app-spinner')).toBeNull();
      expect(api.ticket).not.toHaveBeenCalled();
      testAccess(component).errors.splice(0);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-spinner')).toBeNull();
      const ticket = new Subject<ConsoleSummary>();
      api.ticket.mockReturnValue(ticket);
      params.next({ name: 'vm1', sessionId: 'iso1' });
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-spinner')).not.toBeNull();
      ticket.next(poweredOffSummary as ConsoleSummary);
      ticket.complete();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('cf-console')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('app-spinner')).toBeNull();
      fixture.destroy();
    });
  }

  it('keeps the console mounted while a reconnect refresh waits for a ticket', async () => {
    const initialTicket = new Subject<ConsoleSummary>();
    const refreshedTicket = new Subject<ConsoleSummary>();
    api.ticket.mockReturnValueOnce(initialTicket).mockReturnValueOnce(refreshedTicket);
    await createComponent();

    initialTicket.next(poweredOnSummary as ConsoleSummary);
    fixture.detectChanges();
    const initialConsole = fixture.debugElement.children.find(child => child.componentInstance instanceof ConsoleComponent)
      ?.componentInstance;
    expect(initialConsole).toBeTruthy();

    initialConsole?.reconnectRequest.emit({});
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(api.ticket).toHaveBeenCalledTimes(2);
    expect(fixture.debugElement.children.find(child => child.componentInstance instanceof ConsoleComponent)?.componentInstance)
      .toBe(initialConsole);
    expect(fixture.nativeElement.querySelector('app-spinner')).toBeNull();

    refreshedTicket.next(poweredOnSummary as ConsoleSummary);
    fixture.destroy();
  });

  it('cancels stale route requests and clears the previous VM before loading the next', async () => {
    const first = new Subject<ConsoleSummary>();
    const second = new Subject<ConsoleSummary>();
    api.ticket.mockReturnValueOnce(first).mockReturnValueOnce(second);
    await createComponent();
    params.next({ name: 'vm2', sessionId: 'iso2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(testAccess(component).consoleConfig()).toBeUndefined();
    first.next(poweredOffSummary as ConsoleSummary);
    expect(testAccess(component).consoleConfig()).toBeUndefined();
    testAccess(component).handlePowerOnRequested();
    expect(api.power).not.toHaveBeenCalled();
    first.complete();
    second.next({ ...poweredOffSummary, id: 'vm2' } as ConsoleSummary);
    second.complete();
    fixture.detectChanges();
    testAccess(component).handlePowerOnRequested();
    expect(api.power).toHaveBeenCalledExactlyOnceWith({ id: 'vm2', type: VmOperationTypeEnum.start });
    fixture.destroy();
    const calls = api.ticket.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.ticket.mock.calls.length).toBe(calls);
  });

  it('does not cancel a slow ticket request every five seconds', async () => {
    api.ticket.mockReturnValue(NEVER);
    await createComponent();
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.ticket).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  for (const status of [401, 403]) {
    it(`stops automatic polling on ${status} without showing off`, async () => {
      api.ticket.mockReturnValue(throwError(() => ({ status })));
      await createComponent();
      await vi.advanceTimersByTimeAsync(15000);
      expect(api.ticket).toHaveBeenCalledTimes(1);
      expect(testAccess(component).vmPowerState()).toBe('unknown');
      expect(api.power).not.toHaveBeenCalled();
    });
  }

  it('times out a handshake and retries on the next poll', async () => {
    api.ticket.mockReturnValue(of(poweredOnSummary as ConsoleSummary));
    await createComponent();
    await vi.advanceTimersByTimeAsync(10000);
    expect(connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20000);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(connect.mock.calls.length).toBeGreaterThan(1);
    fixture.destroy();
  });

  it('distinguishes unavailable and suspended state from off', async () => {
    api.ticket.mockReturnValue(of({ ...poweredOffSummary, state: null } as ConsoleSummary));
    await createComponent();
    expect(testAccess(component).vmPowerState()).toBe('unknown');
    api.ticket.mockReturnValue(of({ ...poweredOffSummary, state: 'suspended' } as ConsoleSummary));
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(testAccess(component).vmPowerState()).toBe('suspended');
    const status = fixture.nativeElement.querySelector('cf-console-status').shadowRoot as ShadowRoot;
    expect(status.textContent).toContain('VM suspended');
    expect(status.querySelector('button')).toBeNull();
  });
});
