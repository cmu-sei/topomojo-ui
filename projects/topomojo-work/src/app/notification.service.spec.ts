// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { HubConnectionState } from '@microsoft/signalr';
import { NotificationService } from './notification.service';

describe('NotificationService hub sends', () => {
  // Skip the constructor: it builds a real SignalR connection.
  const withConnection = (state: HubConnectionState, invoke: jasmine.Spy): NotificationService => {
    const svc = Object.create(NotificationService.prototype) as NotificationService;
    (svc as any).connection = { state, invoke };
    (svc as any).hubState = { id: 'ws1' };
    return svc;
  };

  it('does not invoke the hub while disconnected', () => {
    const invoke = jasmine.createSpy('invoke');
    const svc = withConnection(HubConnectionState.Disconnected, invoke);
    svc.cursorChanged([]);
    svc.edited([]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('catches a rejected send', async () => {
    const rejected = Promise.reject(new Error('Cannot send data'));
    const invoke = jasmine.createSpy('invoke').and.returnValue(rejected);
    spyOn(console, 'error');
    const svc = withConnection(HubConnectionState.Connected, invoke);
    svc.cursorChanged([{ s: { l: 1, c: 1 } }]);
    expect(invoke).toHaveBeenCalledWith('CursorChanged', 'ws1', [{ s: { l: 1, c: 1 } }]);
    await rejected.catch(() => undefined);
    await Promise.resolve();
    expect(console.error).toHaveBeenCalled();
  });
});
