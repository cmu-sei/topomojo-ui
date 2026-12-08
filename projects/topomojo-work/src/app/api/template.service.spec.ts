// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { ChangedTemplate, ChangedTemplateDetail, TemplateClone, TemplateDetail, TemplateLink, TemplateReLink } from './gen/models';
import { TemplateService } from './template.service';

interface Endpoint {
  name: string;
  call: (api: TemplateService) => Observable<unknown>;
  method: string;
  url: string;
  body: unknown;
}

const RESPONSE = { id: 'response-1' };
const TPL = 't-1';
const LINK: TemplateLink = { templateId: TPL, workspaceId: 'ws-1' };
const RELINK: TemplateReLink = { templateId: TPL, workspaceId: 'ws-1', parentId: 't-0' };
const CHANGED: ChangedTemplate = { id: TPL, name: 'web', variant: 0 };
const DETAIL: TemplateDetail = { id: TPL, name: 'web', networks: 'lan' };
const CHANGED_DETAIL: ChangedTemplateDetail = { id: TPL, guestinfo: 'key=value' };
const CLONE: TemplateClone = { id: TPL, name: 'web copy' };

describe('TemplateService', () => {
  let api: TemplateService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([TemplateService]) });
    api = TestBed.inject(TemplateService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: each endpoint sends its method, its URL under ApiSettings.api (searches as query strings, favorite
   * ids URI-encoded) and its body, and passes the response through.
   * Interacts with: the real TemplateService and GeneratedTemplateService over HttpTestingController, the
   * ApiSettings stub (TEST_API).
   * Data: template t-1, a template search with audience and parent, link and detail models.
   */
  it.each<Endpoint>([
    {
      name: 'list',
      call: (a) => a.list({ term: 'web', aud: 'everyone', pid: 't-0', filter: ['published'] }),
      method: 'GET',
      url: `${TEST_API}/templates?term=web&aud=everyone&pid=t-0&filter=published`,
      body: null,
    },
    { name: 'listSiblings (published)', call: (a) => a.listSiblings(TPL, true), method: 'GET', url: `${TEST_API}/template/${TPL}/siblings?pub=true`, body: null },
    { name: 'listSiblings (all)', call: (a) => a.listSiblings(TPL, false), method: 'GET', url: `${TEST_API}/template/${TPL}/siblings`, body: null },
    { name: 'load', call: (a) => a.load(TPL), method: 'GET', url: `${TEST_API}/template/${TPL}`, body: null },
    { name: 'delete', call: (a) => a.delete(TPL), method: 'DELETE', url: `${TEST_API}/template/${TPL}`, body: null },
    { name: 'update', call: (a) => a.update(CHANGED), method: 'PUT', url: `${TEST_API}/template`, body: CHANGED },
    { name: 'link', call: (a) => a.link(LINK), method: 'POST', url: `${TEST_API}/template`, body: LINK },
    { name: 'unlink', call: (a) => a.unlink(LINK), method: 'POST', url: `${TEST_API}/template/unlink`, body: LINK },
    { name: 'relink', call: (a) => a.relink(RELINK), method: 'POST', url: `${TEST_API}/template/relink`, body: RELINK },
    { name: 'loadDetail', call: (a) => a.loadDetail(TPL), method: 'GET', url: `${TEST_API}/template-detail/${TPL}`, body: null },
    { name: 'createDetail', call: (a) => a.createDetail(DETAIL), method: 'POST', url: `${TEST_API}/template-detail`, body: DETAIL },
    { name: 'updateDetail', call: (a) => a.updateDetail(CHANGED_DETAIL), method: 'PUT', url: `${TEST_API}/template-detail`, body: CHANGED_DETAIL },
    { name: 'clone', call: (a) => a.clone(CLONE), method: 'POST', url: `${TEST_API}/template/clone`, body: CLONE },
    { name: 'listTemplateFavorites', call: (a) => a.listTemplateFavorites(), method: 'GET', url: `${TEST_API}/template-favorites`, body: null },
    { name: 'favoriteTemplate', call: (a) => a.favoriteTemplate('t 1/x'), method: 'PUT', url: `${TEST_API}/template-favorite/t%201%2Fx`, body: null },
    { name: 'unfavoriteTemplate', call: (a) => a.unfavoriteTemplate('t 1/x'), method: 'DELETE', url: `${TEST_API}/template-favorite/t%201%2Fx`, body: null },
  ])('$name sends $method $url', ({ call, method, url, body }) => {
    const responses = recordEmissions(call(api));

    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(body);
    req.flush(RESPONSE);

    expect(responses).toEqual([RESPONSE]);
  });
});
