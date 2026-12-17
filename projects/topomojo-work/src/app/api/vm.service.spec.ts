// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { ConfigService } from '../config.service';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { VmOperation, VmOperationTypeEnum } from './gen/models';
import { VmService } from './vm.service';

interface Endpoint {
  name: string;
  call: (api: VmService) => Observable<unknown>;
  method: string;
  url: string;
  body: unknown;
}

const RESPONSE = { id: 'response-1' };
const VM = 'vm-1';
const OPERATION: VmOperation = { id: VM, type: VmOperationTypeEnum.start };

describe('VmService', () => {
  let api: VmService;
  let http: HttpTestingController;
  let config: { showTab: ReturnType<typeof vi.fn<ConfigService['showTab']>> };

  beforeEach(() => {
    config = { showTab: vi.fn<ConfigService['showTab']>() } satisfies Pick<ConfigService, 'showTab'>;
    TestBed.configureTestingModule({
      providers: getDefaultProviders([VmService, { provide: ConfigService, useValue: config }]),
    });
    api = TestBed.inject(VmService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: each endpoint sends its method, its URL under ApiSettings.api (list with the filter as its query
   * string, left out when empty) and its body, and passes the response through.
   * Interacts with: the real VmService and GeneratedVmService over HttpTestingController, the ApiSettings stub
   * (TEST_API).
   * Data: VM vm-1, a start operation, a config change, a question answer, host esx-1.
   */
  it.each<Endpoint>([
    { name: 'list (filtered)', call: (a) => a.list('ws-1'), method: 'GET', url: `${TEST_API}/vms?filter=ws-1`, body: null },
    { name: 'list (all)', call: (a) => a.list(''), method: 'GET', url: `${TEST_API}/vms`, body: null },
    { name: 'load', call: (a) => a.load(VM), method: 'GET', url: `${TEST_API}/vm/${VM}`, body: null },
    { name: 'delete', call: (a) => a.delete(VM), method: 'DELETE', url: `${TEST_API}/vm/${VM}`, body: null },
    { name: 'updateState', call: (a) => a.updateState(OPERATION), method: 'PUT', url: `${TEST_API}/vm`, body: OPERATION },
    { name: 'updateConfig', call: (a) => a.updateConfig(VM, { key: 'iso', value: 'a.iso' }), method: 'PUT', url: `${TEST_API}/vm/${VM}/change`, body: { key: 'iso', value: 'a.iso' } },
    { name: 'answerVmQuestion', call: (a) => a.answerVmQuestion(VM, { questionId: 'q-1', choiceKey: 'yes' }), method: 'PUT', url: `${TEST_API}/vm/${VM}/answer`, body: { questionId: 'q-1', choiceKey: 'yes' } },
    { name: 'getVmIsos', call: (a) => a.getVmIsos(VM), method: 'GET', url: `${TEST_API}/vm/${VM}/isos`, body: null },
    { name: 'getVmNets', call: (a) => a.getVmNets(VM), method: 'GET', url: `${TEST_API}/vm/${VM}/nets`, body: null },
    { name: 'getVmTicket', call: (a) => a.getVmTicket(VM), method: 'GET', url: `${TEST_API}/vm-console/${VM}`, body: null },
    { name: 'getTemplateVm', call: (a) => a.getTemplateVm('t-1'), method: 'GET', url: `${TEST_API}/vm-template/t-1`, body: null },
    { name: 'deployTemplate', call: (a) => a.deployTemplate('t-1'), method: 'POST', url: `${TEST_API}/vm-template/t-1`, body: {} },
    { name: 'initializeTemplate', call: (a) => a.initializeTemplate('t-1'), method: 'PUT', url: `${TEST_API}/vm-template/t-1`, body: {} },
    { name: 'reloadHost', call: (a) => a.reloadHost('esx-1'), method: 'POST', url: `${TEST_API}/pod/esx-1`, body: {} },
  ])('$name sends $method $url', ({ call, method, url, body }) => {
    const responses = recordEmissions(call(api));

    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(body);
    req.flush(RESPONSE);

    expect(responses).toEqual([RESPONSE]);
  });

  /**
   * Verifies: openConsole opens the work app's console route for the VM, dropping the isolation tag after `#`.
   * Interacts with: ConfigService.showTab (stubbed).
   * Data: VM vm-1 named 'kali#gs-1', and one named 'server' with no tag.
   */
  it.each([
    ['kali#gs-1', '/console/vm-1/kali'],
    ['server', '/console/vm-1/server'],
  ])('opens the console for VM name %s', (name, url) => {
    api.openConsole(VM, name);

    expect(config.showTab).toHaveBeenCalledWith(url);
  });
});
