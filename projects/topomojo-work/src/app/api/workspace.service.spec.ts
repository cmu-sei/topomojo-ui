// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { ChallengeSpec, IsoFile, Search, Workspace } from './gen/models';
import { WorkspaceService } from './workspace.service';

interface Endpoint {
  name: string;
  call: (api: WorkspaceService) => Observable<unknown>;
  method: string;
  url: string;
  body: unknown;
}

const RESPONSE = { id: 'response-1' };
const WS = 'ws-1';

describe('WorkspaceService', () => {
  let api: WorkspaceService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([WorkspaceService]) });
    api = TestBed.inject(WorkspaceService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: each endpoint sends its method, its URL under ApiSettings.api, and its body, and passes the response
   * body through.
   * Interacts with: the real WorkspaceService and GeneratedWorkspaceService over HttpTestingController, the
   * ApiSettings stub (TEST_API).
   * Data: workspace ws-1, a worker, a challenge, and plain models.
   */
  it.each<Endpoint>([
    { name: 'create', call: (a) => a.create({ name: 'Lab' }), method: 'POST', url: `${TEST_API}/workspace`, body: { name: 'Lab' } },
    { name: 'clone', call: (a) => a.clone(WS), method: 'POST', url: `${TEST_API}/workspace/${WS}/clone`, body: {} },
    { name: 'update', call: (a) => a.update({ id: WS, name: 'Lab 2' }), method: 'PUT', url: `${TEST_API}/workspace`, body: { id: WS, name: 'Lab 2' } },
    { name: 'privilegedUpdate', call: (a) => a.privilegedUpdate({ id: WS, templateLimit: 5 }), method: 'PUT', url: `${TEST_API}/workspace/priv`, body: { id: WS, templateLimit: 5 } },
    { name: 'delete', call: (a) => a.delete(WS), method: 'DELETE', url: `${TEST_API}/workspace/${WS}`, body: null },
    { name: 'getStats', call: (a) => a.getStats(WS), method: 'GET', url: `${TEST_API}/workspace/${WS}/stats`, body: null },
    { name: 'deleteWorkspaceGames', call: (a) => a.deleteWorkspaceGames(WS), method: 'DELETE', url: `${TEST_API}/workspace/${WS}/games`, body: null },
    { name: 'generateInvitation', call: (a) => a.generateInvitation(WS), method: 'PUT', url: `${TEST_API}/workspace/${WS}/invite`, body: {} },
    { name: 'enlist', call: (a) => a.enlist('CODE1'), method: 'POST', url: `${TEST_API}/worker/CODE1`, body: {} },
    { name: 'deleteWorker', call: (a) => a.deleteWorker({ workspaceId: WS, subjectId: 'user-9' }), method: 'DELETE', url: `${TEST_API}/workspace/${WS}/worker/user-9`, body: null },
    { name: 'getWorkspaceIsos', call: (a) => a.getWorkspaceIsos(WS), method: 'GET', url: `${TEST_API}/workspace/${WS}/isos`, body: null },
    { name: 'getWorkspaceNets', call: (a) => a.getWorkspaceNets(WS), method: 'GET', url: `${TEST_API}/workspace/${WS}/nets`, body: null },
    { name: 'getWorkspaceTemplates', call: (a) => a.getWorkspaceTemplates(WS), method: 'GET', url: `${TEST_API}/workspace/${WS}/templates`, body: null },
    { name: 'getWorkspaceChallenge', call: (a) => a.getWorkspaceChallenge(WS), method: 'GET', url: `${TEST_API}/challenge/${WS}`, body: null },
    { name: 'putWorkspaceChallenge', call: (a) => a.putWorkspaceChallenge(WS, { text: 'Find it' } as ChallengeSpec), method: 'PUT', url: `${TEST_API}/challenge/${WS}`, body: { text: 'Find it' } },
    { name: 'exportWorkspaces', call: (a) => a.exportWorkspaces([WS, 'ws-2']), method: 'POST', url: `${TEST_API}/admin/export`, body: [WS, 'ws-2'] },
    { name: 'importWorkspaces', call: (a) => a.importWorkspaces(), method: 'GET', url: `${TEST_API}/admin/import`, body: null },
    { name: 'listWorkspaceFavorites', call: (a) => a.listWorkspaceFavorites(), method: 'GET', url: `${TEST_API}/workspace-favorites`, body: null },
    { name: 'favoriteWorkspace', call: (a) => a.favoriteWorkspace(WS), method: 'PUT', url: `${TEST_API}/workspace-favorite/${WS}`, body: {} },
    { name: 'unfavoriteWorkspace', call: (a) => a.unfavoriteWorkspace(WS), method: 'DELETE', url: `${TEST_API}/workspace-favorite/${WS}`, body: null },
    { name: 'deleteIso', call: (a) => a.deleteIso(WS, 'iso/ws-1/disk 1.iso'), method: 'DELETE', url: `${TEST_API}/workspace/${WS}/iso?path=iso/ws-1/disk%201.iso`, body: null },
    { name: 'checkIsoUsage', call: (a) => a.checkIsoUsage(WS, 'iso/ws-1/a.iso'), method: 'GET', url: `${TEST_API}/workspace/${WS}/iso-usage?path=iso/ws-1/a.iso`, body: null },
  ])('$name sends $method $url', ({ call, method, url, body }) => {
    const responses = recordEmissions(call(api));

    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(body);
    req.flush(RESPONSE);

    expect(responses).toEqual([RESPONSE]);
  });

  /**
   * Verifies: list builds its query string from the search: arrays repeat the key, empty values (empty string,
   * 0, false, null, undefined) are left out, keys and values are URI-encoded, and an empty search sends no `?`.
   * Interacts with: GeneratedService.paramify through list, HttpTestingController.
   * Data: search models with terms, paging, sort and filter arrays.
   */
  it.each([
    [{ term: 'red team', skip: 20, take: 10, sort: 'name', filter: ['public', 'mine'] }, '?term=red%20team&skip=20&take=10&sort=name&filter=public&filter=mine'],
    [{ term: '', skip: 0, take: 0, filter: [] }, ''],
    [{ term: 'a&b=c/d' }, '?term=a%26b%3Dc%2Fd'],
    [{ term: 'x', sort: undefined, filter: undefined }, '?term=x'],
  ] as [Search, string][])('lists workspaces for search %o', (search, query) => {
    recordEmissions(api.list(search));

    const req = http.expectOne(`${TEST_API}/workspaces${query}`);
    expect(req.request.method).toBe('GET');
    req.flush([]);
  });

  /**
   * Verifies: paramify leaves out false and null values too, and ignores inherited properties.
   * Interacts with: GeneratedService.paramify through list, HttpTestingController.
   * Data: a search whose prototype carries an extra key and whose own values are false and null.
   */
  it('lists workspaces without false, null or inherited values', () => {
    const search = Object.assign(Object.create({ inherited: 'yes' }), { term: 'lab', flag: false, none: null }) as Search;

    recordEmissions(api.list(search));

    http.expectOne(`${TEST_API}/workspaces?term=lab`).flush([]);
  });

  /**
   * Verifies: load sorts the workspace's templates by name, ignoring case, and leaves a workspace without templates
   * as it came.
   * Interacts with: GeneratedWorkspaceService.load, HttpTestingController.
   * Data: templates named web, Alpha, db; a workspace with no templates.
   */
  it('sorts the loaded workspace templates by name', () => {
    const loaded = recordEmissions(api.load(WS));
    http.expectOne(`${TEST_API}/workspace/${WS}`).flush({
      id: WS,
      templates: [{ name: 'web' }, { name: 'Alpha' }, { name: 'db' }],
    });

    const empty = recordEmissions(api.load('ws-2'));
    http.expectOne(`${TEST_API}/workspace/ws-2`).flush({ id: 'ws-2' });

    expect((loaded[0] as Workspace).templates?.map((t) => t.name)).toEqual(['Alpha', 'db', 'web']);
    expect(empty).toEqual([{ id: 'ws-2' }]);
  });

  /**
   * Verifies: downloadWorkspaces posts the ids and asks for a Blob.
   * Interacts with: HttpTestingController.
   * Data: two workspace ids; the API answers a zip blob.
   */
  it('downloads workspaces as a blob', () => {
    const blobs = recordEmissions(api.downloadWorkspaces([WS, 'ws-2']));

    const req = http.expectOne(`${TEST_API}/admin/download`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual([WS, 'ws-2']);
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['zip'], { type: 'application/zip' }));

    expect(blobs).toHaveLength(1);
  });

  /**
   * Verifies: uploadWorkspaces posts every file as `files`, named by its folder-relative path when the browser
   * gives one (folder upload) and by its name otherwise.
   * Interacts with: HttpTestingController, FormData.
   * Data: a file from a folder upload (ws/a.json) and a plain file b.zip.
   */
  it('uploads workspace files with their relative paths', () => {
    const inFolder = new File(['{}'], 'a.json');
    Object.defineProperty(inFolder, 'webkitRelativePath', { value: 'ws/a.json' });
    const plain = new File(['zip'], 'b.zip');

    recordEmissions(api.uploadWorkspaces([inFolder, plain]));

    const req = http.expectOne(`${TEST_API}/admin/upload`);
    expect(req.request.method).toBe('POST');
    const files = (req.request.body as FormData).getAll('files') as File[];
    expect(files.map((f) => f.name)).toEqual(['ws/a.json', 'b.zip']);
    req.flush(['ws-3']);
  });

  /**
   * Verifies: syncWorkspaceFavorites loads the favorite ids and publishes them as a set on workspaceFavorites$.
   * Interacts with: listWorkspaceFavorites over HttpTestingController, workspaceFavorites$.
   * Data: favorites ws-1 and ws-2.
   */
  it('publishes the synced workspace favorites', () => {
    const favorites = recordEmissions(api.workspaceFavorites$);
    const synced = recordEmissions(api.syncWorkspaceFavorites());

    http.expectOne(`${TEST_API}/workspace-favorites`).flush([WS, 'ws-2']);

    expect(synced).toEqual([new Set([WS, 'ws-2'])]);
    expect(favorites).toEqual([new Set(), new Set([WS, 'ws-2'])]);
  });

  describe('getIsos', () => {
    const isoPaths = ['iso/global/ubuntu-22.iso', `iso/${WS}/tools.iso`, 'iso/global/Kali.iso'];

    function isosFor(id: string, filter: Parameters<WorkspaceService['getIsos']>[1]) {
      return recordEmissions(api.getIsos(id, filter));
    }

    /**
     * Verifies: getIsos maps the workspace's ISO paths to files named by the last path segment, and serves the
     * same workspace from its cache until refresh is set or another workspace is asked for.
     * Interacts with: HttpTestingController (workspace isos).
     * Data: three ISO paths; calls for ws-1, ws-1 again, ws-1 with refresh, ws-2.
     */
    it('caches the ISO list per workspace until refreshed', () => {
      const first = isosFor(WS, {});
      http.expectOne(`${TEST_API}/workspace/${WS}/isos`).flush({ iso: isoPaths });
      expect(first).toEqual([
        [
          { path: 'iso/global/ubuntu-22.iso', display: 'ubuntu-22.iso' },
          { path: `iso/${WS}/tools.iso`, display: 'tools.iso' },
          { path: 'iso/global/Kali.iso', display: 'Kali.iso' },
        ],
      ]);

      expect(isosFor(WS, {})).toEqual(first);
      http.expectNone(`${TEST_API}/workspace/${WS}/isos`);

      isosFor(WS, { refresh: true });
      http.expectOne(`${TEST_API}/workspace/${WS}/isos`).flush({ iso: [] });

      isosFor('ws-2', {});
      http.expectOne(`${TEST_API}/workspace/ws-2/isos`).flush({});
    });

    /**
     * Verifies: local keeps only the workspace's own ISOs (paths that contain its id), and term keeps the files
     * whose name contains it.
     * Interacts with: HttpTestingController (workspace isos), the cache.
     * Data: the three ISO paths; local; term 'tools'.
     */
    it.each([
      [{ local: true }, ['tools.iso']],
      [{ term: 'tools' }, ['tools.iso']],
      [{ term: '22' }, ['ubuntu-22.iso']],
    ])('filters the ISO list by %o', (filter, names) => {
      const result = isosFor(WS, filter);
      http.expectOne(`${TEST_API}/workspace/${WS}/isos`).flush({ iso: isoPaths });

      expect((result[0] as IsoFile[]).map((f) => f.display)).toEqual(names);
    });

    /**
     * Verifies: the term is matched as a case-sensitive regular expression (current behavior): 'kali' does not
     * find Kali.iso, and '.' matches every name.
     * Interacts with: HttpTestingController (workspace isos).
     * Data: the three ISO paths; terms 'kali' and '.'.
     */
    it.each([
      ['kali', []],
      ['.', ['ubuntu-22.iso', 'tools.iso', 'Kali.iso']],
    ])('matches the term "%s" as a case-sensitive pattern (current behavior)', (term, names) => {
      const result = isosFor(WS, { term });
      http.expectOne(`${TEST_API}/workspace/${WS}/isos`).flush({ iso: isoPaths });

      // Current behavior; see the defects list.
      expect((result[0] as IsoFile[]).map((f) => f.display)).toEqual(names);
    });

    /**
     * Verifies: a term that is not a valid regular expression makes the list observable error with a SyntaxError
     * (current behavior).
     * Interacts with: HttpTestingController (workspace isos).
     * Data: the three ISO paths; term 'c++'.
     */
    it('errors on a term that is not a valid pattern (current behavior)', () => {
      const errors: unknown[] = [];
      api.getIsos(WS, { term: 'c++' }).subscribe({ error: (e) => errors.push(e) });
      http.expectOne(`${TEST_API}/workspace/${WS}/isos`).flush({ iso: isoPaths });

      // Current behavior; see the defects list.
      expect(errors).toHaveLength(1);
      expect(errors[0]).toBeInstanceOf(SyntaxError);
    });
  });
});
