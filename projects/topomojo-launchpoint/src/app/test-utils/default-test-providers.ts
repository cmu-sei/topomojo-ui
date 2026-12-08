// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

// The topomojo-launchpoint defaults. The shared helpers live in
// topomojo-work's src/app/test-utils; this file and render-component.ts are
// the launchpoint's own, so its specs get its own services. ApiService is
// root-provided; a placeholder keeps specs from building the real client.

import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { ClipboardService } from 'projects/topomojo-work/src/app/clipboard.service';
import {
  AnyProvider,
  mergeProviders,
  unstubbed,
} from 'projects/topomojo-work/src/app/test-utils/unstubbed';
import { ApiService } from '../api.service';
import { HttpInterceptorService } from '../http-interceptor.service';

export function getDefaultProviders(
  overrides?: readonly AnyProvider[],
): AnyProvider[] {
  const defaults: AnyProvider[] = [
    // HttpClient as AppModule provides it (with the app's interceptor),
    // backed by the testing backend so nothing reaches the network.
    provideHttpClient(withInterceptorsFromDi()),
    provideHttpClientTesting(),
    { provide: HTTP_INTERCEPTORS, useClass: HttpInterceptorService, multi: true },

    // App services
    unstubbed(ApiService),
    unstubbed(ClipboardService),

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
