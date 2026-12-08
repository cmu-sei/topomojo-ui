// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, Input, inject, provideEnvironmentInitializer, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { fireEvent, screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { ActivatedRoute, provideRouter, Router, RouterModule } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import { Workspace, WorkspaceStats } from '../api/gen/models';
import { WorkspaceService } from '../api/workspace.service';
import { ConfigService } from '../config.service';
import { NotificationService } from '../notification.service';
import { activatedRouteStub } from '../test-utils/activated-route';
import { ApiStub } from '../test-utils/api-stub';
import { getDefaultProviders } from '../test-utils/default-test-providers';
import { renderComponent } from '../test-utils/render-component';
import { CamelspacePipe } from '../utility/camelspace.pipe';
import { SpinnerComponent } from '../utility/spinner/spinner.component';
import { WorkspaceEditorComponent } from './workspace-editor.component';

@Component({ selector: 'app-presence-bar', template: '', standalone: false })
class PresenceBarStubComponent {}

// Projects its content so the workspace id the editor places inside stays in the DOM.
@Component({ selector: 'app-clipspan', template: '<ng-content></ng-content>', standalone: false })
class ClipspanStubComponent {}

@Component({ selector: 'app-settings-editor', template: '', standalone: false })
class SettingsEditorStubComponent {
  @Input() workspace!: Workspace;
}

@Component({ selector: 'app-templates-editor', template: '', standalone: false })
class TemplatesEditorStubComponent {
  @Input() workspace!: Workspace;
}

@Component({ selector: 'app-document-editor', template: '', standalone: false })
class DocumentEditorStubComponent {
  @Input() summary!: Workspace;
}

@Component({ selector: 'app-challenge-editor', template: '', standalone: false })
class ChallengeEditorStubComponent {
  @Input() summary!: Workspace;
}

@Component({ selector: 'app-files-editor', template: '', standalone: false })
class FilesEditorStubComponent {
  @Input() summary!: Workspace;
}

@Component({ selector: 'app-workspace-player', template: '', standalone: false })
class WorkspacePlayerStubComponent {
  @Input() summary!: Workspace;
}

const sectionStubs: Record<string, Type<unknown>> = {
  settings: SettingsEditorStubComponent,
  templates: TemplatesEditorStubComponent,
  document: DocumentEditorStubComponent,
  challenge: ChallengeEditorStubComponent,
  files: FilesEditorStubComponent,
  play: WorkspacePlayerStubComponent,
};

function workspace(id = 'ws-1'): Workspace {
  return {
    id,
    name: 'Web Exploits Lab',
    description: '',
    tags: '',
    author: '',
    audience: '',
    templateScope: '',
  } as Workspace;
}

const stats: WorkspaceStats = { id: 'ws-1', activeGamespaceCount: 1, launchCount: 7, lastActivity: '2026-12-01' };

describe('WorkspaceEditorComponent', () => {
  // Route changes are debounced by 500 ms (rxjs debounceTime: setInterval and Date.now).
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  interface RenderOptions {
    section?: string;
    enableUpload?: boolean;
    load?: (id: string) => Observable<Workspace>;
    getStats?: (id: string) => Observable<WorkspaceStats>;
    settle?: boolean;
  }

  async function renderEditor(options: RenderOptions = {}) {
    const { section = 'settings', enableUpload = true } = options;
    const workspaceApi = {
      load: vi.fn(options.load ?? ((id: string) => of(workspace(id)))),
      getStats: vi.fn(options.getStats ?? ((id: string) => of({ ...stats, id }))),
    } satisfies ApiStub<WorkspaceService>;
    const hub = {
      joinChannel: vi.fn((_id: string) => Promise.resolve()),
      leaveChannel: vi.fn(() => Promise.resolve()),
    } satisfies Pick<NotificationService, 'joinChannel' | 'leaveChannel'>;
    const route = activatedRouteStub({}, { id: 'ws-1', section });
    const result = await renderComponent(WorkspaceEditorComponent, {
      declarations: [
        PresenceBarStubComponent,
        ClipspanStubComponent,
        SpinnerComponent,
        CamelspacePipe,
        ...Object.values(sectionStubs),
      ],
      providers: [
        { provide: WorkspaceService, useValue: workspaceApi },
        { provide: NotificationService, useValue: hub },
        { provide: ActivatedRoute, useValue: route.route },
        // The real ConfigService; the editor reads settings.enable_upload in its constructor.
        provideEnvironmentInitializer(() => {
          const config = inject(ConfigService);
          config.settings = { ...config.settings, enable_upload: enableUpload };
        }),
      ],
    });
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const config = TestBed.inject(ConfigService);
    const settle = async () => {
      await vi.advanceTimersByTimeAsync(500);
      result.fixture.detectChanges();
    };
    if (options.settle !== false) {
      await settle();
    }
    const stub = <T>(type: Type<T>) => result.fixture.debugElement.query(By.directive(type))?.componentInstance as T;
    return { ...result, workspaceApi, hub, route, navigate, navigateByUrl, config, settle, stub };
  }

  /**
   * Verifies: a spinner shows until the route settles, then the workspace loads with its stats, joins
   * its hub channel and is remembered as the last page.
   * Interacts with: ActivatedRoute.params, WorkspaceService.load and getStats,
   * NotificationService.joinChannel, the real ConfigService.
   * Data: route ws-1/settings.
   */
  it('loads the workspace from the route and joins its channel', async () => {
    const { container, workspaceApi, hub, config, settle, stub } = await renderEditor({ settle: false });

    expect(container.querySelector('app-spinner')).toBeInTheDocument();
    expect(workspaceApi.load).not.toHaveBeenCalled();

    await settle();

    expect(workspaceApi.load).toHaveBeenCalledExactlyOnceWith('ws-1');
    expect(workspaceApi.getStats).toHaveBeenCalledExactlyOnceWith('ws-1');
    expect(hub.joinChannel).toHaveBeenCalledExactlyOnceWith('ws-1');
    expect(config.getLocal().last).toBe('topo/ws-1/settings');
    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Web Exploits Lab' })).toBeInTheDocument();
    expect(screen.getByText(/Workspace ID:/)).toHaveTextContent('Workspace ID: ws-1');
    expect(container.querySelector('app-presence-bar')).toBeInTheDocument();
    expect(stub(SettingsEditorStubComponent).workspace).toEqual({ ...workspace(), stats });
  });

  /**
   * Verifies: on the routed editor, the section links point at each sibling section of the workspace,
   * Files included when uploads are enabled.
   * Interacts with: the real router (RouterTestingHarness), relative routerLinks, ConfigService.settings.
   * Data: /topo/ws-1/settings routed to the editor; enable_upload true (the environment default).
   */
  it('links to every section of the routed workspace', async () => {
    const workspaceApi = {
      load: vi.fn((id: string) => of(workspace(id))),
      getStats: vi.fn((id: string) => of({ ...stats, id })),
    } satisfies ApiStub<WorkspaceService>;
    const hub = {
      joinChannel: vi.fn((_id: string) => Promise.resolve()),
      leaveChannel: vi.fn(() => Promise.resolve()),
    } satisfies Pick<NotificationService, 'joinChannel' | 'leaveChannel'>;
    TestBed.configureTestingModule({
      imports: [RouterModule],
      declarations: [
        WorkspaceEditorComponent,
        PresenceBarStubComponent,
        ClipspanStubComponent,
        SpinnerComponent,
        CamelspacePipe,
        ...Object.values(sectionStubs),
      ],
      providers: [
        provideRouter([{ path: 'topo/:id/:section', component: WorkspaceEditorComponent }]),
        ...getDefaultProviders([
          { provide: WorkspaceService, useValue: workspaceApi },
          { provide: NotificationService, useValue: hub },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/topo/ws-1/settings', WorkspaceEditorComponent);
    await vi.advanceTimersByTimeAsync(500);
    harness.detectChanges();
    // routerLinkActive applies its class once the links it watches exist, on the next check.
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Settings', '/topo/ws-1/settings'],
      ['Templates', '/topo/ws-1/templates'],
      ['Document', '/topo/ws-1/document'],
      ['Challenge', '/topo/ws-1/challenge'],
      ['Files', '/topo/ws-1/files'],
      ['Play', '/topo/ws-1/play'],
    ]);
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveClass('text-primary');
    expect(screen.getByRole('link', { name: 'Play' })).not.toHaveClass('text-primary');
  });

  /**
   * Verifies: the Files link is left out when uploads are disabled.
   * Interacts with: ConfigService.settings.enable_upload.
   * Data: enable_upload false.
   */
  it('hides the Files link when uploads are disabled', async () => {
    await renderEditor({ enableUpload: false });

    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Files' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: each route section shows its editor, and only that one, with the loaded workspace.
   * Interacts with: the ngSwitch over the section, the section editor stubs.
   * Data: route ws-1 with each section in turn.
   */
  it.each(Object.keys(sectionStubs))('shows the %s section editor', async (section) => {
    const { stub } = await renderEditor({ section });

    for (const [name, type] of Object.entries(sectionStubs)) {
      const instance = stub(type) as { workspace?: Workspace; summary?: Workspace } | undefined;
      if (name === section) {
        expect(instance?.workspace ?? instance?.summary).toEqual({ ...workspace(), stats });
      } else {
        expect(instance).toBeUndefined();
      }
    }
  });

  /**
   * Verifies: a new section on the same workspace switches the editor without reloading the workspace,
   * and the remembered last page keeps the first section (current behavior).
   * Interacts with: ActivatedRoute.params (setParams), WorkspaceService.load, the real ConfigService.
   * Data: ws-1/settings, then ws-1/templates.
   */
  it('switches sections without reloading the workspace', async () => {
    const { route, workspaceApi, settle, stub, config } = await renderEditor();

    route.setParams({ id: 'ws-1', section: 'templates' });
    await settle();

    expect(stub(TemplatesEditorStubComponent).workspace.id).toBe('ws-1');
    expect(stub(SettingsEditorStubComponent)).toBeUndefined();
    expect(workspaceApi.load).toHaveBeenCalledTimes(1);
    // Current behavior; see the defects list.
    expect(config.getLocal().last).toBe('topo/ws-1/settings');
  });

  /**
   * Verifies: a different workspace in the route loads it and joins its channel.
   * Interacts with: ActivatedRoute.params, WorkspaceService.load, NotificationService.joinChannel.
   * Data: ws-1/settings, then ws-2/document.
   */
  it('loads another workspace when the route id changes', async () => {
    const { route, workspaceApi, hub, settle, stub, config } = await renderEditor();

    route.setParams({ id: 'ws-2', section: 'document' });
    await settle();

    expect(workspaceApi.load).toHaveBeenLastCalledWith('ws-2');
    expect(hub.joinChannel).toHaveBeenLastCalledWith('ws-2');
    expect(stub(DocumentEditorStubComponent).summary.id).toBe('ws-2');
    expect(config.getLocal().last).toBe('topo/ws-2/document');
  });

  /**
   * Verifies: missing stats still show the workspace, with empty stats.
   * Interacts with: WorkspaceService.getStats (errors).
   * Data: getStats fails with a 500.
   */
  it('shows the workspace when its stats fail to load', async () => {
    const { stub } = await renderEditor({ getStats: () => throwError(() => new Error('500')) });

    expect(screen.getByRole('heading', { level: 1, name: 'Web Exploits Lab' })).toBeInTheDocument();
    expect(stub(SettingsEditorStubComponent).workspace.stats).toEqual({});
  });

  /**
   * Verifies: a workspace that fails to load shows the API's message (camel case spaced), forgets the
   * last page, joins no channel, and Continue goes home.
   * Interacts with: WorkspaceService.load (errors), the real CamelspacePipe, ConfigService, Router.navigateByUrl.
   * Data: load fails with { error: { message: 'ResourceNotFound' } }.
   */
  it('shows the load error and goes home on Continue', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { hub, config, navigateByUrl, container } = await renderEditor({
      load: () => throwError(() => ({ error: { message: 'ResourceNotFound' } })),
    });

    expect(screen.getByRole('heading', { level: 2, name: 'Resource Not Found' })).toBeInTheDocument();
    expect(container.querySelector('app-spinner')).not.toBeInTheDocument();
    expect(hub.joinChannel).not.toHaveBeenCalled();
    expect(config.getLocal().last).toBe('');

    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(navigateByUrl).toHaveBeenCalledExactlyOnceWith('/');
  });

  /**
   * Verifies: the error falls back to the error's own message.
   * Interacts with: WorkspaceService.load (errors), CamelspacePipe.
   * Data: load fails with an Error('NotAllowed').
   */
  it('shows the error message when the response has no body message', async () => {
    await renderEditor({ load: () => throwError(() => new Error('NotAllowed')) });

    expect(screen.getByRole('heading', { level: 2, name: 'Not Allowed' })).toBeInTheDocument();
  });

  /**
   * Verifies: Ctrl+1 to Ctrl+6 open the six sections and cancel the browser shortcut; other keys pass.
   * Interacts with: the document keydown listener, Router.navigate (spy).
   * Data: workspace ws-1 loaded; Ctrl+Digit1..6, then Ctrl+Digit7 and a plain Digit2.
   */
  it('opens sections with Ctrl+1 to Ctrl+6', async () => {
    const { navigate } = await renderEditor();

    for (const digit of [1, 2, 3, 4, 5, 6]) {
      expect(fireEvent.keyDown(document, { ctrlKey: true, code: `Digit${digit}` })).toBe(false);
    }
    expect(fireEvent.keyDown(document, { ctrlKey: true, code: 'Digit7' })).toBe(true);
    expect(fireEvent.keyDown(document, { code: 'Digit2' })).toBe(true);

    expect(navigate.mock.calls).toEqual(
      ['settings', 'templates', 'document', 'challenge', 'files', 'play'].map((s) => [['topo', 'ws-1', s]]),
    );
  });

  /**
   * Verifies: section shortcuts do nothing before the route has settled on a workspace.
   * Interacts with: the document keydown listener, Router.navigate (spy).
   * Data: rendered without letting the 500 ms debounce pass; Ctrl+Digit1.
   */
  it('ignores section shortcuts before a workspace is chosen', async () => {
    const { navigate } = await renderEditor({ settle: false });

    expect(fireEvent.keyDown(document, { ctrlKey: true, code: 'Digit1' })).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  /**
   * Verifies: leaving the editor leaves the hub channel.
   * Interacts with: NotificationService.leaveChannel, fixture.destroy.
   * Data: workspace ws-1 loaded, then the editor destroyed.
   */
  it('leaves the hub channel when closed', async () => {
    const { hub, fixture } = await renderEditor();

    fixture.destroy();

    expect(hub.leaveChannel).toHaveBeenCalledTimes(1);
  });
});
