// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConsoleRequest, ConsoleSummary, KeyValuePair, VmOperation, VmOptions } from './consoles-api.models';
import { ApiSettings } from './api/api-settings';

@Injectable({ providedIn: 'root' })
export class ConsolesApiService {
  url = '';
  private readonly apiSettings = inject(ApiSettings);

  constructor(
    private http: HttpClient
  ) {
    this.url = this.apiSettings.api;
  }

  redeem(token: string): Observable<any> {
    return this.http.post<any>(this.url + '/user/login?ticket=' + token, {});
  }

  ticket(model: ConsoleRequest): Observable<ConsoleSummary> {
    return this.http.get<ConsoleSummary>(this.url + `/vm-console/${model.name}%23${model.sessionId}`);
  }

  power(model: VmOperation): Observable<any> {
    return this.http.put(this.url + '/vm', model);
  }

  update(id: string, change: KeyValuePair): Observable<any> {
    return this.http.put<any>(this.url + '/vm/' + id + '/change', change);
  }

  nets(id: string): Observable<VmOptions> {
    return this.http.get<VmOptions>(this.url + '/vm/' + id + '/nets');
  }
}
