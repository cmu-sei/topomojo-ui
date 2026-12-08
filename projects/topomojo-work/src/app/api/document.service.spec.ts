// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpEventType } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { DocumentService } from './document.service';

interface Endpoint {
  name: string;
  call: (api: DocumentService) => Observable<unknown>;
  method: string;
  url: string;
  body: unknown;
}

const RESPONSE = { id: 'response-1' };
const DOC = 'ws-1';

describe('DocumentService', () => {
  let api: DocumentService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([DocumentService]) });
    api = TestBed.inject(DocumentService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: each endpoint sends its method, its URL under ApiSettings.api and its body, and passes the response
   * through; the document text is sent as the raw body.
   * Interacts with: the real DocumentService and GeneratedDocumentService over HttpTestingController, the
   * ApiSettings stub (TEST_API).
   * Data: document ws-1, markdown text, image a b.png.
   */
  it.each<Endpoint>([
    { name: 'updateDocument', call: (a) => a.updateDocument(DOC, '# Lab\n'), method: 'PUT', url: `${TEST_API}/document/${DOC}`, body: '# Lab\n' },
    { name: 'listImages', call: (a) => a.listImages(DOC), method: 'GET', url: `${TEST_API}/images/${DOC}`, body: null },
    { name: 'deleteImage', call: (a) => a.deleteImage(DOC, 'a b.png'), method: 'DELETE', url: `${TEST_API}/image/${DOC}?filename=a%20b.png`, body: null },
  ])('$name sends $method $url', ({ call, method, url, body }) => {
    const responses = recordEmissions(call(api));

    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(body);
    req.flush(RESPONSE);

    expect(responses).toEqual([RESPONSE]);
  });

  /**
   * Verifies: getDocument fetches the markdown as text.
   * Interacts with: HttpTestingController.
   * Data: document ws-1.
   */
  it('loads the document as text', () => {
    const texts = recordEmissions(api.getDocument(DOC));

    const req = http.expectOne(`${TEST_API}/document/${DOC}`);
    expect(req.request.method).toBe('GET');
    expect(req.request.responseType).toBe('text');
    req.flush('# Lab');

    expect(texts).toEqual(['# Lab']);
  });

  /**
   * Verifies: uploadImage posts the image as the form field `file`, with its name, to the document's image route.
   * Interacts with: HttpTestingController, FormData.
   * Data: map.png for document ws-1.
   */
  it('uploads an image as form data', () => {
    const responses = recordEmissions(api.uploadImage(DOC, new File(['png'], 'map.png')));

    const req = http.expectOne(`${TEST_API}/image/${DOC}`);
    expect(req.request.method).toBe('POST');
    expect(((req.request.body as FormData).get('file') as File).name).toBe('map.png');
    req.flush({ filename: 'map.png', url: '/docs/ws-1/map.png' });

    expect(responses).toEqual([{ filename: 'map.png', url: '/docs/ws-1/map.png' }]);
  });

  /**
   * Verifies: uploadImageWithProgress posts the same form with progress reporting, and emits the upload progress
   * and then the response.
   * Interacts with: HttpTestingController (progress event and response).
   * Data: map.png for document ws-1; 50 of 100 bytes sent.
   */
  it('uploads an image with progress events', () => {
    const events = recordEmissions(api.uploadImageWithProgress(DOC, new File(['png'], 'map.png')));

    const req = http.expectOne(`${TEST_API}/image/${DOC}`);
    expect(req.request.method).toBe('POST');
    expect(req.request.reportProgress).toBe(true);
    expect(((req.request.body as FormData).get('file') as File).name).toBe('map.png');
    req.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    req.flush({ filename: 'map.png', url: '/docs/ws-1/map.png' });

    expect(events.map((e) => e.type)).toEqual([HttpEventType.Sent, HttpEventType.UploadProgress, HttpEventType.Response]);
  });
});
