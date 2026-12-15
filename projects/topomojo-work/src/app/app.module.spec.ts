// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  getPlatform,
  NgModule,
  NgModuleRef,
  provideZoneChangeDetection,
} from '@angular/core';
import {
  HttpBackend,
  HttpErrorResponse,
  HttpEvent,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { Route, Router } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import exampleSettings from 'projects/topomojo-work/src/assets/example-settings.json';
import { AboutComponent } from './about/about.component';
import { AdminGuard } from './admin.guard';
import { AdminModule } from './admin/admin.module';
import { ObserveComponent } from './admin/observe/observe.component';
import { AppComponent } from './app.component';
import { AppModule } from './app.module';
import { AppLayoutComponent } from './app-layout/app-layout.component';
import { AuthGuard, logoutGuard } from './auth.guard';
import { ConsoleLayoutComponent } from './console-layout/console-layout.component';
import { EnlistComponent } from './enlist/enlist.component';
import { GamespaceComponent } from './gamespace/gamespace.component';
import { GamespaceJoinComponent } from './gamespace-join/gamespace-join.component';
import { HomeComponent } from './home/home.component';
import { LoginComponent } from './login/login.component';
import { ObserverGuard } from './observer.guard';
import { OidcComponent } from './oidc/oidc.component';
import { PageNotFoundComponent } from './page-not-found/page-not-found.component';
import { UserService } from './user.service';
import { WorkspaceEditorComponent } from './workspace-editor/workspace-editor.component';
import { fakeCssSupports } from './test-utils/css-supports';
import { mockHubConnectionBuilder } from './test-utils/fake-hub-connection';

/**
 * Serves the tracked example settings for assets/settings.json, as the app's
 * settings initializer requests it. Every other request (the API) fails with
 * a 404, which the app handles. The ignored, machine-specific settings.json is
 * never read.
 */
class AssetsBackend implements HttpBackend {
  static requests: string[] = [];

  handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    AssetsBackend.requests.push(`${req.method} ${req.url}`);
    if (req.url === 'assets/settings.json') {
      return of(new HttpResponse({ status: 200, url: req.url, body: structuredClone(exampleSettings) }));
    }
    return throwError(() => new HttpErrorResponse({ status: 404, statusText: 'Not Found', url: req.url }));
  }
}

/** AppModule with the test backend; its own providers win over the ones AppModule imports. */
@NgModule({
  imports: [AppModule],
  providers: [{ provide: HttpBackend, useClass: AssetsBackend }],
})
class TestAppModule {
  ngDoBootstrap(appRef: ApplicationRef): void {
    appRef.bootstrap(AppComponent);
  }
}

/** The route table without functions, for a readable comparison. */
function shape(routes: Route[] | undefined): unknown[] | undefined {
  return routes?.map((r) => ({
    path: r.path,
    ...(r.component ? { component: r.component } : {}),
    ...(r.pathMatch ? { pathMatch: r.pathMatch } : {}),
    ...(r.redirectTo ? { redirectTo: r.redirectTo } : {}),
    ...(r.canLoad ? { canLoad: r.canLoad } : {}),
    ...(r.canActivate ? { canActivate: r.canActivate } : {}),
    ...(r.canActivateChild ? { canActivateChild: r.canActivateChild } : {}),
    ...(r.loadChildren ? { loadChildren: 'lazy' } : {}),
    ...(r.children ? { children: shape(r.children) } : {}),
  }));
}

describe('AppModule', () => {
  let moduleRef: NgModuleRef<TestAppModule> | undefined;
  let host: HTMLElement;

  beforeEach(() => {
    // UserService polls registration on timer(1000, 1800000), an rxjs interval no destroy stops; fake
    // intervals are dropped with the fake clock after the test.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    // AppComponent validates the example settings' brand color with CSS.supports, which jsdom lacks.
    fakeCssSupports();
    // The example settings leave apphost empty, so the hub URL is the relative `hub`. SignalR resolves a
    // relative URL only in a browser; under Node (jsdom included) it throws while building the connection.
    mockHubConnectionBuilder();
    AssetsBackend.requests = [];
    host = document.createElement('app-root');
    document.body.appendChild(host);
  });

  afterEach(() => {
    moduleRef?.destroy();
    moduleRef = undefined;
    host.remove();
    vi.useRealTimers();
    localStorage.clear();
    const root = document.documentElement;
    root.style.removeProperty('--brand-color');
    root.style.removeProperty('--app-bg-image');
    root.classList.remove('has-bg-image', 'dark-theme', 'light-theme');
  });

  /**
   * Starts AppModule as main.ts does (bootstrapModule with zone change detection), on the test platform, with
   * the tracked example settings. The app initializers (settings, then the user registration) must finish.
   */
  async function bootstrap(): Promise<NgModuleRef<TestAppModule>> {
    moduleRef = await getPlatform()!.bootstrapModule(TestAppModule, {
      applicationProviders: [provideZoneChangeDetection()],
    });
    await moduleRef.injector.get(ApplicationRef).whenStable();
    return moduleRef;
  }

  /**
   * Verifies: the real AppModule starts in dev mode with no console error (no NG0800, no missing provider): the
   * settings initializer loads the example settings, the registration initializer resolves for a signed-out user
   * (the OIDC authority is set, no user is stored), and the app shell renders the configured app name.
   * This test does not check zone change detection (step 3 adds that check).
   * Interacts with: the real AppModule and every provider it imports, an HttpBackend serving
   * src/assets/example-settings.json, oidc-client-ts with an empty localStorage, a fake hub connection builder.
   * Data: the tracked example-settings.json (appname TopoMojo, authority https://devid.cmusei.dev).
   */
  it('starts the app with the example settings', async () => {
    expect(exampleSettings.oidc.authority).toBe('https://devid.cmusei.dev');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const ref = await bootstrap();

    expect(AssetsBackend.requests).toContain('GET assets/settings.json');
    const users = ref.injector.get(UserService);
    expect(users.init$.value).toBe(true);
    expect(users.user$.value).toBeNull();
    // AuthService logs the authority it builds the UserManager for.
    expect(log).toHaveBeenCalledWith('https://devid.cmusei.dev');
    expect(host.querySelector('.navbar-brand')).toHaveTextContent('TopoMojo');
    expect(host.querySelector('app-home')).toBeInTheDocument();
    expect(document.documentElement.style.getPropertyValue('--brand-color')).toBe('#c41230');
  });

  /**
   * Verifies: the router holds the app's route table: the console route, and under the layout the public pages,
   * the signed-in pages behind AuthGuard, the observer page behind ObserverGuard, the lazy admin module behind
   * AdminGuard, and the not-found page.
   * Interacts with: the real AppModule (AppRoutingModule) via Router.config.
   * Data: the tracked example-settings.json.
   */
  it('registers the app routes with their guards', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const ref = await bootstrap();

    expect(shape(ref.injector.get(Router).config)).toEqual([
      { path: 'c', component: ConsoleLayoutComponent },
      {
        path: '',
        component: AppLayoutComponent,
        children: [
          { path: '', component: HomeComponent, pathMatch: 'full' },
          { path: 'about', component: AboutComponent },
          { path: 'login', component: LoginComponent },
          { path: 'oidc', component: OidcComponent },
          { path: 'oidc-silent', component: OidcComponent },
          {
            path: '',
            canActivate: [AuthGuard],
            canActivateChild: [AuthGuard],
            children: [
              { path: 'logout', canActivate: [logoutGuard], children: [] },
              { path: 'mojo/:id/:slug/:code', component: GamespaceJoinComponent },
              { path: 'mojo/:id', children: [{ path: '**', component: GamespaceComponent }] },
              { path: 'topo/:id/invite/:code', component: EnlistComponent },
              { path: 'topo/:id/:section', component: WorkspaceEditorComponent },
              { path: 'topo/:id', pathMatch: 'full', redirectTo: 'topo/:id/settings' },
              {
                path: 'observe',
                component: ObserveComponent,
                canLoad: [ObserverGuard],
                canActivate: [ObserverGuard],
                canActivateChild: [ObserverGuard],
              },
              {
                path: 'admin',
                canLoad: [AdminGuard],
                canActivate: [AdminGuard],
                canActivateChild: [AdminGuard],
                loadChildren: 'lazy',
              },
            ],
          },
          { path: '**', component: PageNotFoundComponent },
        ],
      },
    ]);
  });

  /**
   * Verifies: the admin route lazily loads AdminModule.
   * Interacts with: the admin route's loadChildren.
   * Data: the tracked example-settings.json.
   */
  it('loads the admin module lazily', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const ref = await bootstrap();
    const guarded = ref.injector.get(Router).config[1].children?.find((r) => r.canActivate?.includes(AuthGuard));
    const admin = guarded?.children?.find((r) => r.path === 'admin');

    expect(await admin?.loadChildren?.()).toBe(AdminModule);
  });
});
