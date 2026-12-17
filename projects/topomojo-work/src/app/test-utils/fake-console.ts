// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { Component, input, output, Type } from '@angular/core';
import { vi } from 'vitest';
import {
  ConsoleComponent,
  ConsoleComponentConfig,
  ConsoleComponentNetworkConfig,
  ConsoleConnectionStatus,
  ConsoleNetworkConnectionRequest,
  ConsoleNetworkDisconnectionRequest,
  ConsolePowerRequest,
  ConsoleToolbarComponentBase,
  ConsoleVmActivity,
  ConsoleVmPowerState,
} from '@cmusei/console-forge';

/** The public inputs, outputs and methods of Console Forge's `<cf-console>`. */
type ConsolePublicApi = Pick<
  ConsoleComponent,
  | 'autoConnect'
  | 'config'
  | 'isViewOnly'
  | 'networkConfig'
  | 'toolbarComponent'
  | 'toolbarDisabled'
  | 'vmPowerState'
  | 'vmActivity'
  | 'connectFailed'
  | 'connectionStatusChanged'
  | 'consoleClipboardUpdated'
  | 'consoleRecorded'
  | 'ctrlAltDelSent'
  | 'localClipboardUpdated'
  | 'networkConnectionRequested'
  | 'networkDisconnectRequested'
  | 'powerOnRequested'
  | 'powerRequestSent'
  | 'reconnectRequest'
  | 'screenshotCopied'
  | 'connect'
  | 'disconnect'
>;

/**
 * Stands in for Console Forge's `<cf-console>`, which opens a VNC or WMKS
 * session jsdom cannot run. Same selector, inputs and outputs as the real
 * `ConsoleComponent` (checked against its type), and it provides itself as
 * `ConsoleComponent`, so a parent's `viewChild(ConsoleComponent)` finds it.
 *
 * A test reads what the parent bound through the inputs
 * (`fake.config().url`, `fake.vmPowerState()`, `fake.vmActivity()`,
 * `fake.networkConfig()`) and plays the console's side by emitting its
 * outputs (`fake.connectionStatusChanged.emit('connected')`,
 * `fake.powerOnRequested.emit()`, `fake.reconnectRequest.emit(config)`).
 *
 * `connect` returns a promise that stays pending, like a handshake that has
 * not finished; `disconnect` resolves. Both are `vi.fn`s per instance, so a
 * test can change them or count calls.
 */
@Component({
  selector: 'cf-console',
  template: '',
  providers: [{ provide: ConsoleComponent, useExisting: FakeConsoleComponent }],
})
export class FakeConsoleComponent implements ConsolePublicApi {
  autoConnect = input(true);
  config = input.required<ConsoleComponentConfig>();
  isViewOnly = input(false);
  networkConfig = input<ConsoleComponentNetworkConfig | undefined>();
  toolbarComponent = input<Type<ConsoleToolbarComponentBase> | undefined>();
  toolbarDisabled = input(false);
  vmPowerState = input<ConsoleVmPowerState>('unknown');
  vmActivity = input<ConsoleVmActivity | undefined>();

  connectFailed = output<Error>();
  connectionStatusChanged = output<ConsoleConnectionStatus | undefined>();
  consoleClipboardUpdated = output<string>();
  consoleRecorded = output<Blob>();
  ctrlAltDelSent = output<void>();
  localClipboardUpdated = output<ClipboardItem>();
  networkConnectionRequested = output<ConsoleNetworkConnectionRequest>();
  networkDisconnectRequested = output<ConsoleNetworkDisconnectionRequest | undefined>();
  powerOnRequested = output<void>();
  powerRequestSent = output<ConsolePowerRequest>();
  reconnectRequest = output<ConsoleComponentConfig>();
  screenshotCopied = output<Blob>();

  connect = vi.fn((_config: ConsoleComponentConfig) => new Promise<void>(() => {}));
  disconnect = vi.fn(() => Promise.resolve());
}
