// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VmControllerComponent } from './vm-controller.component';
import { VmService } from '../../api/vm.service';
import { ConfigService } from '../../config.service';
import { NotificationService } from '../../notification.service';
import { Subject } from 'rxjs';

describe('VmControllerComponent', () => {
  let component: VmControllerComponent;
  let config: Pick<ConfigService, 'openConsole'>;

  beforeEach(() => {
    config = { openConsole: vi.fn() };
    component = new VmControllerComponent(
      {} as VmService,
      config as ConfigService,
      { vmEvents: new Subject() } as unknown as NotificationService
    );
  });

  afterEach(() => component.ngOnDestroy());

  it('refreshes missing identity without opening a malformed URL, then opens when identity arrives', () => {
    const refresh = vi.spyOn(component, 'do').mockImplementation(() => {});
    component.vm = { id: '123', name: '' };
    component.console();
    expect(config.openConsole).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledExactlyOnceWith('refresh');
    expect(component.errors[0].message).toContain('identity is still loading');
    component.taskResolve({ id: '123', name: 'Ubuntu#workspace-id' });
    component.console();
    expect(config.openConsole).toHaveBeenCalledExactlyOnceWith({ name: 'Ubuntu', sessionId: 'workspace-id' });
    expect(component.errors).toEqual([]);
  });
});
