// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

// The topomojo-work defaults. The app's API client (api/*.service.ts over
// api/gen) is provided by ApiModule, not in root, so every service a
// component injects is listed here: a missing one is an NG0201 error rather
// than a silently real service. No @cmusei/crucible-common service is
// injected anywhere in the app, so none is listed.

import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { AdminService } from '../api/admin.service';
import { ApiSettings } from '../api/api-settings';
import { ConsoleService } from '../api/console.service';
import { DispatchService } from '../api/dispatch.service';
import { DocumentService } from '../api/document.service';
import { FileService } from '../api/file.service';
import { GamespaceService } from '../api/gamespace.service';
import { ProfileService } from '../api/profile.service';
import { TemplateService } from '../api/template.service';
import { VmService } from '../api/vm.service';
import { WorkspaceService } from '../api/workspace.service';
import { AuthService } from '../auth.service';
import { ClipboardService } from '../clipboard.service';
import { ConsolesApiService } from '../consoles-api.service';
import { NotificationService } from '../notification.service';
import { ThemeService } from '../theme.service';
import { UserService } from '../user.service';
import { AnyProvider, mergeProviders, unstubbed } from './unstubbed';

/** The API root the default ApiSettings stub reports. */
export const TEST_API = 'http://test-api/api';

export function getDefaultProviders(
  overrides?: readonly AnyProvider[],
): AnyProvider[] {
  const defaults: AnyProvider[] = [
    // HttpClient for the real root services that hold one (ConfigService),
    // backed by the testing backend so nothing reaches the network.
    provideHttpClient(),
    provideHttpClientTesting(),

    // App services that reach the network, the browser or a timer. State
    // services (ConfigService, CollaborationService, ChallengeFormService,
    // ModalService) stay real. UserService starts a registration timer over
    // AuthService.tokenState$; a spec that tests roles provides the real one
    // through signedInUserProviders() (signed-in-user.ts).
    unstubbed(AuthService),
    unstubbed(UserService),
    unstubbed(NotificationService),
    unstubbed(ConsolesApiService),
    unstubbed(ClipboardService),
    unstubbed(ThemeService),

    // The API client: one `unstubbed(...)` per service ApiModule provides.
    // A test that needs an endpoint passes `{ provide: XService, useValue: xApi }`
    // built with `satisfies ApiStub<XService>`.
    { provide: ApiSettings, useValue: { api: TEST_API, docs: 'http://test-api/docs' } },
    unstubbed(AdminService),
    unstubbed(ConsoleService),
    unstubbed(DispatchService),
    unstubbed(DocumentService),
    unstubbed(FileService),
    unstubbed(GamespaceService),
    unstubbed(ProfileService),
    unstubbed(TemplateService),
    unstubbed(VmService),
    unstubbed(WorkspaceService),

    // Router
    {
      provide: ActivatedRoute,
      useValue: {
        params: of({}),
        paramMap: of(convertToParamMap({})),
        queryParams: of({}),
        queryParamMap: of(convertToParamMap({})),
        snapshot: {
          params: {},
          paramMap: convertToParamMap({}),
          queryParams: {},
          queryParamMap: convertToParamMap({}),
        },
      },
    },
  ];

  return mergeProviders(defaults, overrides);
}
