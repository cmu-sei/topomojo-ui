// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertModule } from 'ngx-bootstrap/alert';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { VmControllerComponent } from './vm-controller.component';
import { VmService } from '../../api/vm.service';
import { HypervisorTypeEnum, TemplateSummary, Vm, VmOperationTypeEnum, VmStateEnum } from '../../api/gen/models';
import { ConfigService } from '../../config.service';
import { HubEvent, NotificationService } from '../../notification.service';
import { ErrorDivComponent } from '../error-div/error-div.component';
import { CamelspacePipe } from '../camelspace.pipe';
import { renderComponent } from '../../test-utils/render-component';
import { ApiStub } from '../../test-utils/api-stub';

const template: TemplateSummary = { id: 'tmpl-1', name: 'Ubuntu', workspaceId: 'workspace-id', isLinked: false };

const runningVm: Vm = {
  id: '123',
  name: 'Ubuntu#workspace-id',
  status: 'deployed',
  state: VmStateEnum.running,
  hypervisorType: HypervisorTypeEnum.vsphere,
};

const actor = { id: 'user-2', name: 'Other User', color: 'blue' };

/** The VmState the API's VmController broadcasts with each VM event. */
const vmEventModel = (id: string, isRunning = true) => ({ id, name: 'Ubuntu', isolationId: 'workspace-id', isRunning });

describe('VmControllerComponent', () => {
  beforeEach(() => {
    // Date too: debounceTime measures the idle time with Date.now().
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderController(options: {
    vm?: Vm;
    template?: TemplateSummary;
    hideDelete?: boolean;
    vmApi?: ApiStub<VmService>;
  } = {}) {
    const vmEvents = new Subject<HubEvent>();
    const vmApi = {
      load: vi.fn((id: string): Observable<Vm> => of({ ...runningVm, id })),
      getTemplateVm: vi.fn((_id: string): Observable<Vm> => of({ status: 'initialized' })),
      initializeTemplate: vi.fn((_id: string): Observable<number> => of(100)),
      deployTemplate: vi.fn((_id: string): Observable<Vm> => of(runningVm)),
      updateState: vi.fn((op: { id: string; type: string }): Observable<Vm> => of({ ...runningVm, id: op.id })),
      ...options.vmApi,
    } satisfies ApiStub<VmService>;
    const config = { openConsole: vi.fn() } satisfies Pick<ConfigService, 'openConsole'>;
    const hub = { vmEvents } satisfies Pick<NotificationService, 'vmEvents'>;
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const result = await renderComponent(VmControllerComponent, {
      declarations: [ErrorDivComponent, CamelspacePipe],
      imports: [CommonModule, FontAwesomeModule, TooltipModule, AlertModule],
      providers: [
        { provide: VmService, useValue: vmApi },
        { provide: ConfigService, useValue: config },
        { provide: NotificationService, useValue: hub },
      ],
      componentInputs: {
        template: options.template ?? template,
        vm: options.vm ?? runningVm,
        ...(options.hideDelete !== undefined ? { hideDelete: options.hideDelete } : {}),
      },
    });
    /** Lets the debounced task run and re-renders. */
    const settle = async (ms = 300) => {
      await vi.advanceTimersByTimeAsync(ms);
      result.fixture.detectChanges();
    };
    await settle();
    return { ...result, vmApi, config, vmEvents, user, settle };
  }

  function controlButtons(): string[] {
    const group = screen.getByRole('group', { name: 'vm control buttons' });
    return within(group).getAllByRole('button').map(b => b.getAttribute('aria-label')!);
  }

  function errorAlerts(): string[] {
    return screen.queryAllByRole('alert').map(a =>
      a.textContent!.replace(a.querySelector('button')?.textContent ?? '', '').trim());
  }

  /**
   * Verifies: opening the console of a VM whose name lacks its session part refreshes the VM instead of opening
   * a malformed console URL, and says the identity is loading; once the refreshed VM has its full name, the
   * console opens with its name and session ID and the error clears.
   * Interacts with: the console button, VmService.load (stubbed), ConfigService.openConsole (stubbed), the error alert.
   * Data: VM 123 named "" on the first load, then "Ubuntu#workspace-id".
   */
  it('refreshes missing identity without opening a malformed URL, then opens when identity arrives', async () => {
    const load = vi.fn<(id: string) => Observable<Vm>>()
      .mockReturnValueOnce(of({ id: '123', name: '' }))
      .mockReturnValueOnce(of({ id: '123', name: 'Ubuntu#workspace-id' }));
    const { config, user, settle, vmApi } = await renderController({ vm: { id: '123', name: '' }, vmApi: { load } });
    expect(vmApi.load).toHaveBeenCalledExactlyOnceWith('123');

    await user.click(screen.getByRole('button', { name: 'console' }));

    expect(config.openConsole).not.toHaveBeenCalled();
    expect(errorAlerts()).toEqual([expect.stringContaining('identity is still loading')]);
    await settle();
    // the console click asked for exactly one refresh
    expect(vmApi.load).toHaveBeenCalledTimes(2);
    expect(vmApi.load).toHaveBeenLastCalledWith('123');

    await user.click(screen.getByRole('button', { name: 'console' }));

    expect(config.openConsole).toHaveBeenCalledExactlyOnceWith({ name: 'Ubuntu', sessionId: 'workspace-id' });
    expect(errorAlerts()).toEqual([]);
  });

  /**
   * Verifies: until the first load answers, the controller shows its loading placeholder and no buttons.
   * Interacts with: VmService.load (never answers).
   * Data: a VM with an id.
   */
  it('shows the loading placeholder until the VM loads', async () => {
    const { vmApi } = await renderController({ vmApi: { load: vi.fn(() => NEVER) } });

    expect(vmApi.load).toHaveBeenCalledExactlyOnceWith('123');
    expect(screen.getByText('load')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'vm control buttons' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: a running vSphere VM of an unlinked template offers refresh, console, stop, save, revert and
   * delete, in that order, and no start, initialize or deploy.
   * Interacts with: VmService.load (stubbed).
   * Data: a running vSphere VM; an unlinked template.
   */
  it('offers stop, save, revert and delete for a running vSphere VM', async () => {
    await renderController();

    expect(controlButtons()).toEqual(['refresh', 'console', 'stop', 'save', 'revert', 'delete']);
  });

  /**
   * Verifies: a stopped Proxmox VM of a linked template offers start but no stop, save or revert, and
   * hideDelete removes delete.
   * Interacts with: VmService.load (stubbed).
   * Data: an off Proxmox VM; a linked template; hideDelete set.
   */
  it('offers start for a stopped VM and hides save, revert and delete when they do not apply', async () => {
    await renderController({
      template: { ...template, isLinked: true },
      hideDelete: true,
      vmApi: { load: vi.fn((id: string) => of<Vm>({ ...runningVm, id, state: VmStateEnum.off, hypervisorType: HypervisorTypeEnum.proxmox })) },
    });

    expect(controlButtons()).toEqual(['refresh', 'console', 'start']);
  });

  /**
   * Verifies: a template with no VM loads the template's VM and offers its lifecycle step: initialize for a
   * created template, deploy for an initialized one, and no console.
   * Interacts with: VmService.getTemplateVm (stubbed).
   * Data: no VM id; the template VM is created, or initialized.
   */
  it.each([
    { status: 'created', buttons: ['refresh', 'initialize'] },
    { status: 'initialized', buttons: ['refresh', 'deploy'] },
  ])('offers $buttons.1 for a template VM that is $status', async ({ status, buttons }) => {
    const { vmApi } = await renderController({ vm: {}, vmApi: { getTemplateVm: vi.fn(() => of<Vm>({ status })) } });

    expect(vmApi.getTemplateVm).toHaveBeenCalledExactlyOnceWith('tmpl-1');
    expect(controlButtons()).toEqual(buttons);
  });

  /**
   * Verifies: start, stop and save send that operation for the VM, show the task while it runs, then show the
   * VM's new state.
   * Interacts with: the start/stop/save buttons, VmService.updateState (held open, then answers).
   * Data: a running vSphere VM (stop, save) or a stopped one (start).
   */
  it.each([
    { button: 'start', state: VmStateEnum.off, after: VmStateEnum.running, type: VmOperationTypeEnum.start },
    { button: 'stop', state: VmStateEnum.running, after: VmStateEnum.off, type: VmOperationTypeEnum.stop },
    { button: 'save', state: VmStateEnum.running, after: VmStateEnum.running, type: VmOperationTypeEnum.save },
  ])('sends $button for the VM and shows the task until it finishes', async ({ button, state, after, type }) => {
    const answer = new Subject<Vm>();
    const { vmApi, user, settle } = await renderController({
      vmApi: {
        load: vi.fn((id: string) => of<Vm>({ ...runningVm, id, state })),
        updateState: vi.fn(() => answer),
      },
    });

    await user.click(screen.getByRole('button', { name: button }));
    await settle();

    expect(vmApi.updateState).toHaveBeenCalledExactlyOnceWith({ id: '123', type });
    expect(screen.getByText(button)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'vm control buttons' })).not.toBeInTheDocument();

    answer.next({ ...runningVm, state: after });
    answer.complete();
    await settle(0);

    expect(controlButtons()).toContain(after === VmStateEnum.running ? 'stop' : 'start');
  });

  /**
   * Verifies: revert and delete ask for confirmation first; cancel sends nothing, confirm sends the operation;
   * after a delete the template offers deploy again.
   * Interacts with: the revert/delete buttons, the confirm and cancel buttons, VmService.updateState.
   * Data: a running vSphere VM.
   */
  it.each([
    { button: 'revert', type: VmOperationTypeEnum.revert, buttonsAfter: ['refresh', 'console', 'stop', 'save', 'revert', 'delete'] },
    { button: 'delete', type: VmOperationTypeEnum.delete, buttonsAfter: ['refresh', 'deploy'] },
  ])('confirms $button before sending it', async ({ button, type, buttonsAfter }) => {
    const { vmApi, user, settle } = await renderController();

    await user.click(screen.getByRole('button', { name: button }));
    const confirm = screen.getByRole('group', { name: 'confirm buttons' });
    expect(within(confirm).getByText(`${button}?`)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'cancel delete' }));
    await settle();
    expect(vmApi.updateState).not.toHaveBeenCalled();
    expect(controlButtons()).toContain(button);

    await user.click(screen.getByRole('button', { name: button }));
    await user.click(screen.getByRole('button', { name: 'confirm action' }));
    await settle();

    expect(vmApi.updateState).toHaveBeenCalledExactlyOnceWith({ id: '123', type });
    expect(screen.queryByRole('group', { name: 'confirm buttons' })).not.toBeInTheDocument();
    expect(controlButtons()).toEqual(buttonsAfter);
  });

  /**
   * Verifies: initialize shows the progress the API reports and, while it is under 100%, reloads the
   * template's VM every 2 s until it is done.
   * Interacts with: the initialize button, VmService.initializeTemplate/getTemplateVm.
   * Data: a created template VM; initialize reports 40%; the reload reports an initialized VM.
   */
  it('initializes a template, shows its progress, and polls until done', async () => {
    const getTemplateVm = vi.fn<(id: string) => Observable<Vm>>()
      .mockReturnValueOnce(of({ status: 'created' }))
      .mockReturnValue(of({ status: 'initialized' }));
    const { vmApi, user, settle } = await renderController({
      vm: {},
      vmApi: { getTemplateVm, initializeTemplate: vi.fn(() => of(40)) },
    });

    await user.click(screen.getByRole('button', { name: 'initialize' }));
    await settle();

    expect(vmApi.initializeTemplate).toHaveBeenCalledExactlyOnceWith('tmpl-1');
    expect(screen.getByText(/40%/)).toBeInTheDocument();
    expect(screen.getByText(/initialize/)).toBeInTheDocument();

    await settle(2000);
    await settle(300);

    expect(vmApi.getTemplateVm).toHaveBeenCalledTimes(2);
    expect(controlButtons()).toEqual(['refresh', 'deploy']);
  });

  /**
   * Verifies: deploy deploys the template and shows the deployed VM's controls.
   * Interacts with: the deploy button, VmService.deployTemplate.
   * Data: an initialized template VM; deploy returns a running VM.
   */
  it('deploys a template and shows the deployed VM', async () => {
    const { vmApi, user, settle } = await renderController({ vm: {} });

    await user.click(screen.getByRole('button', { name: 'deploy' }));
    await settle();

    expect(vmApi.deployTemplate).toHaveBeenCalledExactlyOnceWith('tmpl-1');
    expect(controlButtons()).toEqual(['refresh', 'console', 'stop', 'save', 'revert', 'delete']);
  });

  /**
   * Verifies: a failed operation shows its error, and the controller falls back to an empty VM (refresh only).
   * Interacts with: the stop button, VmService.updateState (fails), the error alert.
   * Data: a running VM; the stop request fails with a 500.
   */
  it('shows a failed operation and offers only refresh', async () => {
    const failure = new HttpErrorResponse({ status: 500, statusText: 'Server Error', url: 'http://test-api/api/vm' });
    const { user, settle } = await renderController({ vmApi: { updateState: vi.fn(() => throwError(() => failure)) } });

    await user.click(screen.getByRole('button', { name: 'stop' }));
    await settle();

    expect(errorAlerts()).toEqual(['Http failure response for http://test-api/api/vm: 500 Server Error']);
    expect(controlButtons()).toEqual(['refresh']);
  });

  /**
   * Verifies: a hub event for this VM reloads it; a VM.DELETE event drops the VM and loads the template's VM
   * instead; a VM.DEPLOY event for the template reloads; events for other VMs are ignored.
   * Interacts with: NotificationService.vmEvents (a Subject), VmService.load/getTemplateVm.
   * Data: the VmState payloads the API broadcasts: VM.STOP for VM 999 and 123, VM.DELETE for 123, VM.DEPLOY for tmpl-1.
   */
  it('reloads on hub events for its VM or template', async () => {
    const { vmApi, vmEvents, settle } = await renderController();
    expect(vmApi.load).toHaveBeenCalledTimes(1);

    vmEvents.next({ action: 'VM.STOP', actor, model: vmEventModel('999', false) });
    await settle();
    expect(vmApi.load).toHaveBeenCalledTimes(1);

    vmEvents.next({ action: 'VM.STOP', actor, model: vmEventModel('123', false) });
    await settle();
    expect(vmApi.load).toHaveBeenCalledTimes(2);

    vmEvents.next({ action: 'VM.DELETE', actor, model: vmEventModel('123', false) });
    await settle();
    expect(vmApi.load).toHaveBeenCalledTimes(2);
    expect(vmApi.getTemplateVm).toHaveBeenCalledExactlyOnceWith('tmpl-1');
    expect(controlButtons()).toEqual(['refresh', 'deploy']);

    // VM.DEPLOY carries the template's id (VmController.Deploy).
    vmEvents.next({ action: 'VM.DEPLOY', actor, model: vmEventModel('tmpl-1') });
    await settle();
    expect(vmApi.getTemplateVm).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: after the controller is destroyed, hub events no longer reach it.
   * Interacts with: NotificationService.vmEvents, fixture.destroy().
   * Data: an event for the controller's VM after destruction.
   */
  it('stops listening to hub events when destroyed', async () => {
    const { vmApi, vmEvents, fixture } = await renderController();

    fixture.destroy();

    expect(vmEvents.observed).toBe(false);
    vmEvents.next({ action: 'VM.STOP', actor, model: vmEventModel('123', false) });
    await vi.advanceTimersByTimeAsync(300);
    expect(vmApi.load).toHaveBeenCalledTimes(1);
  });
});
