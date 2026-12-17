// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpEventType } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { FileService } from './file.service';

interface Endpoint {
  name: string;
  call: (api: FileService) => Observable<unknown>;
  method: string;
  url: string;
  body: unknown;
}

describe('FileService', () => {
  let api: FileService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([FileService]) });
    api = TestBed.inject(FileService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: each endpoint sends its method, its URL under ApiSettings.api and its body, and passes the response
   * through.
   * Interacts with: the real FileService and GeneratedFileService over HttpTestingController, the ApiSettings stub
   * (TEST_API).
   * Data: upload id up-1.
   */
  it.each<Endpoint>([
    { name: 'getFileProgress', call: (a) => a.getFileProgress('up-1'), method: 'GET', url: `${TEST_API}/file/progress/up-1`, body: null },
    { name: 'postFileUpload', call: (a) => a.postFileUpload(), method: 'POST', url: `${TEST_API}/file/upload`, body: {} },
  ])('$name sends $method $url', ({ call, method, url, body }) => {
    const responses = recordEmissions(call(api));

    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(body);
    req.flush(42);

    expect(responses).toEqual([42]);
  });

  /**
   * Verifies: uploadIso posts the file with a meta field carrying its size and the workspace as group key, reports
   * progress, and emits the progress and then the response.
   * Interacts with: HttpTestingController (progress event and response), FormData.
   * Data: tools.iso (5 bytes) for workspace ws-1.
   */
  it('uploads an ISO with its size and group key', () => {
    const file = new File(['12345'], 'tools.iso');
    const events = recordEmissions(api.uploadIso('ws-1', file));

    const req = http.expectOne(`${TEST_API}/file/upload`);
    expect(req.request.method).toBe('POST');
    expect(req.request.reportProgress).toBe(true);
    const form = req.request.body as FormData;
    expect(form.get('meta')).toBe('size=5&group-key=ws-1');
    expect((form.get('file') as File).name).toBe('tools.iso');
    req.event({ type: HttpEventType.UploadProgress, loaded: 5, total: 5 });
    req.flush(true);

    expect(events.map((e) => e.type)).toEqual([HttpEventType.Sent, HttpEventType.UploadProgress, HttpEventType.Response]);
  });
});
