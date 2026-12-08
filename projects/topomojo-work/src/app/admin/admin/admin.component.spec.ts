// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, Input } from '@angular/core';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Params } from '@angular/router';
import { screen } from '@testing-library/angular';
import { of } from 'rxjs';
import { AdminFeatures, AdminService } from '../../api/admin.service';
import { ApiStub } from '../../test-utils/api-stub';
import { activatedRouteStub } from '../../test-utils/activated-route';
import { renderComponent } from '../../test-utils/render-component';
import { AdminComponent } from './admin.component';

@Component({ selector: 'app-dashboard', template: '', standalone: false })
class DashboardStub {}

@Component({ selector: 'app-gamespace-browser', template: '', standalone: false })
class GamespaceBrowserStub {
  @Input() fullAdminView = false;
}

@Component({ selector: 'app-workspace-browser', template: '', standalone: false })
class WorkspaceBrowserStub {}

@Component({ selector: 'app-template-browser', template: '', standalone: false })
class TemplateBrowserStub {}

@Component({ selector: 'app-vm-browser', template: '', standalone: false })
class VmBrowserStub {}

@Component({ selector: 'app-global-iso-manager', template: '', standalone: false })
class GlobalIsoManagerStub {}

@Component({ selector: 'app-disk-browser', template: '', standalone: false })
class DiskBrowserStub {}

@Component({ selector: 'app-user-browser', template: '', standalone: false })
class UserBrowserStub {}

@Component({ selector: 'app-setting-browser', template: '', standalone: false })
class SettingBrowserStub {}

@Component({ selector: 'app-log-viewer', template: '', standalone: false })
class LogViewerStub {}

const sectionStubs = [
  DashboardStub,
  GamespaceBrowserStub,
  WorkspaceBrowserStub,
  TemplateBrowserStub,
  VmBrowserStub,
  GlobalIsoManagerStub,
  DiskBrowserStub,
  UserBrowserStub,
  SettingBrowserStub,
  LogViewerStub,
];

describe('AdminComponent', () => {
  // The section comes from route.params through debounceTime(500), which
  // rxjs schedules with setInterval and measures with Date.now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderAdmin(
    params: Params = {},
    features: AdminFeatures = { templateSources: false },
  ) {
    const route = activatedRouteStub({}, params);
    const adminApi = {
      loadVersion: vi.fn(() => of({ commit: 'abc1234' })),
      getFeatures: vi.fn(() => of(features)),
    } satisfies ApiStub<AdminService>;
    const result = await renderComponent(AdminComponent, {
      declarations: sectionStubs,
      providers: [
        { provide: AdminService, useValue: adminApi },
        { provide: ActivatedRoute, useValue: route.route },
      ],
    });
    await vi.advanceTimersByTimeAsync(500);
    result.fixture.detectChanges();
    return { ...result, route, adminApi };
  }

  /**
   * Verifies: the page shows the API's version commit and the admin navigation links.
   * Interacts with: AdminService.loadVersion, AdminService.getFeatures, the real router links.
   * Data: version commit abc1234, template sources off.
   */
  it('shows the API commit and the section links', async () => {
    const { adminApi } = await renderAdmin();

    expect(screen.getByRole('heading', { name: 'Admin Dashboard' })).toBeInTheDocument();
    expect(screen.getByText('abc1234')).toBeInTheDocument();
    expect(adminApi.loadVersion).toHaveBeenCalledTimes(1);
    const links: [string, string][] = [
      ['Dashboard', '/admin/dashboard'],
      ['Gamespaces', '/admin/gamespaces'],
      ['Workspaces', '/admin/workspaces'],
      ['Templates', '/admin/templates'],
      ['Files', '/admin/global-isos'],
      ['Machines', '/admin/machines'],
      ['Users', '/admin/users'],
      ['Settings', '/admin/settings'],
      ['Log', '/admin/log'],
    ];
    for (const [name, href] of links) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
    }
  });

  /**
   * Verifies: the Disks link shows only when the API reports the template sources feature on.
   * Interacts with: AdminService.getFeatures.
   * Data: templateSources true.
   */
  it('shows the Disks link when template sources are on', async () => {
    await renderAdmin({}, { templateSources: true });

    expect(screen.getByRole('link', { name: 'Disks' })).toHaveAttribute('href', '/admin/disks');
  });

  /**
   * Verifies: the Disks link is hidden when the API reports the template sources feature off.
   * Interacts with: AdminService.getFeatures.
   * Data: templateSources false.
   */
  it('hides the Disks link when template sources are off', async () => {
    await renderAdmin({}, { templateSources: false });

    expect(screen.queryByRole('link', { name: 'Disks' })).not.toBeInTheDocument();
  });

  /**
   * Verifies: with no section parameter the dashboard is the section shown, and only it.
   * Interacts with: ActivatedRoute.params, the section child stubs.
   * Data: no route params.
   */
  it('shows the dashboard when no section is given', async () => {
    const { fixture } = await renderAdmin();

    expect(fixture.debugElement.query(By.directive(DashboardStub))).not.toBeNull();
    const shown = sectionStubs.filter((s) => fixture.debugElement.query(By.directive(s)));
    expect(shown).toEqual([DashboardStub]);
  });

  /**
   * Verifies: each section parameter shows exactly its child component.
   * Interacts with: ActivatedRoute.params, the section child stubs.
   * Data: one route param value per row.
   */
  it.each([
    ['dashboard', DashboardStub],
    ['gamespaces', GamespaceBrowserStub],
    ['workspaces', WorkspaceBrowserStub],
    ['templates', TemplateBrowserStub],
    ['machines', VmBrowserStub],
    ['global-isos', GlobalIsoManagerStub],
    ['disks', DiskBrowserStub],
    ['users', UserBrowserStub],
    ['settings', SettingBrowserStub],
    ['log', LogViewerStub],
  ])('shows the %s section', async (section, stub) => {
    const { fixture } = await renderAdmin({ section });

    const shown = sectionStubs.filter((s) => fixture.debugElement.query(By.directive(s)));
    expect(shown).toEqual([stub]);
  });

  /**
   * Verifies: an unknown section shows no section component.
   * Interacts with: ActivatedRoute.params, the section child stubs.
   * Data: section "nope".
   */
  it('shows no section for an unknown section name', async () => {
    const { fixture } = await renderAdmin({ section: 'nope' });

    const shown = sectionStubs.filter((s) => fixture.debugElement.query(By.directive(s)));
    expect(shown).toEqual([]);
  });

  /**
   * Verifies: the Gamespaces section passes fullAdminView true to the gamespace browser.
   * Interacts with: GamespaceBrowserStub's fullAdminView input.
   * Data: section "gamespaces".
   */
  it('opens the gamespace browser in full admin view', async () => {
    const { fixture } = await renderAdmin({ section: 'gamespaces' });

    const browser = fixture.debugElement.query(By.directive(GamespaceBrowserStub))
      .componentInstance as GamespaceBrowserStub;
    expect(browser.fullAdminView).toBe(true);
  });

  /**
   * Verifies: a section change switches the shown child after the debounce and asks the API for features again.
   * Interacts with: ActivatedRoute.params (setParams), AdminService.getFeatures.
   * Data: dashboard, then section "users"; checked before and after the 500 ms debounce.
   */
  it('switches sections after the debounce and asks for the features again', async () => {
    const { fixture, route, adminApi } = await renderAdmin();
    expect(adminApi.getFeatures).toHaveBeenCalledTimes(1);

    route.setParams({ section: 'users' });
    fixture.detectChanges();
    expect(adminApi.getFeatures).toHaveBeenCalledTimes(2);
    expect(fixture.debugElement.query(By.directive(DashboardStub))).not.toBeNull();

    await vi.advanceTimersByTimeAsync(500);
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(UserBrowserStub))).not.toBeNull();
    expect(fixture.debugElement.query(By.directive(DashboardStub))).toBeNull();
  });
});
