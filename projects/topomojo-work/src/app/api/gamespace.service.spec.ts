// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { GameState, Gamespace } from './gen/models';
import { GamespaceService } from './gamespace.service';

interface Endpoint {
  name: string;
  call: (api: GamespaceService) => Observable<unknown>;
  method: string;
  url: string;
  body: unknown;
}

const RESPONSE = { id: 'response-1' };
const GS = 'gs-1';
const NOW = new Date('2026-06-01T12:00:00Z');
const NOT_SET = '0001-01-01T00:00:00+00:00';

function at(offsetMinutes: number): string {
  return new Date(NOW.valueOf() + offsetMinutes * 60_000).toISOString();
}

describe('GamespaceService', () => {
  let api: GamespaceService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([GamespaceService]) });
    api = TestBed.inject(GamespaceService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: each endpoint that passes its response through sends its method, URL under ApiSettings.api and
   * body.
   * Interacts with: the real GamespaceService and GeneratedGamespaceService over HttpTestingController, the
   * ApiSettings stub (TEST_API).
   * Data: gamespace gs-1, a player, a join code.
   */
  it.each<Endpoint>([
    { name: 'delete', call: (a) => a.delete(GS), method: 'DELETE', url: `${TEST_API}/gamespace/${GS}`, body: null },
    { name: 'listPlayers', call: (a) => a.listPlayers(7), method: 'GET', url: `${TEST_API}/players/7`, body: null },
    { name: 'createPlayer', call: (a) => a.createPlayer('JOIN42'), method: 'POST', url: `${TEST_API}/player/JOIN42`, body: {} },
    {
      name: 'deletePlayer',
      call: (a) => a.deletePlayer({ gamespaceId: GS, subjectId: 9, subjectName: 'Pat', permission: 'none', isManager: false }),
      method: 'DELETE',
      url: `${TEST_API}/gamespace/${GS}/player/9`,
      body: null,
    },
    { name: 'challenge', call: (a) => a.challenge(GS), method: 'GET', url: `${TEST_API}/gamespace/${GS}/challenge`, body: null },
    { name: 'getChallengeProgress', call: (a) => a.getChallengeProgress(GS), method: 'GET', url: `${TEST_API}/gamespace/${GS}/challenge/progress`, body: null },
    { name: 'invite', call: (a) => a.invite(GS), method: 'POST', url: `${TEST_API}/gamespace/${GS}/invite`, body: null },
    { name: 'listGamespaceFavorites', call: (a) => a.listGamespaceFavorites(), method: 'GET', url: `${TEST_API}/gamespace-favorites`, body: null },
    { name: 'favoriteGamespace', call: (a) => a.favoriteGamespace(GS), method: 'PUT', url: `${TEST_API}/gamespace-favorite/${GS}`, body: {} },
    { name: 'unfavoriteGamespace', call: (a) => a.unfavoriteGamespace(GS), method: 'DELETE', url: `${TEST_API}/gamespace-favorite/${GS}`, body: null },
  ])('$name sends $method $url', ({ call, method, url, body }) => {
    const responses = recordEmissions(call(api));

    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(body);
    req.flush(RESPONSE);

    expect(responses).toEqual([RESPONSE]);
  });

  describe('game state endpoints', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const runningState = () => ({ id: GS, startTime: at(-10), endTime: NOT_SET, expirationTime: at(50) });

    /**
     * Verifies: each endpoint that returns a game state sends its method, URL and body, and adds the session time
     * window (start to expiration) and gameOver to the response.
     * Interacts with: GeneratedGamespaceService.transform, HttpTestingController.
     * Data: a running gamespace (started 10 minutes ago, expiring in 50); a registration and a submission.
     */
    it.each<Endpoint>([
      { name: 'preview', call: (a) => a.preview('ws-1'), method: 'GET', url: `${TEST_API}/preview/ws-1`, body: null },
      { name: 'load', call: (a) => a.load(GS), method: 'GET', url: `${TEST_API}/gamespace/${GS}`, body: null },
      { name: 'loadState', call: (a) => a.loadState(5), method: 'GET', url: `${TEST_API}/gamespace/5`, body: null },
      { name: 'start', call: (a) => a.start(GS), method: 'POST', url: `${TEST_API}/gamespace/${GS}/start`, body: {} },
      { name: 'stop', call: (a) => a.stop(GS), method: 'POST', url: `${TEST_API}/gamespace/${GS}/stop`, body: {} },
      { name: 'complete', call: (a) => a.complete(GS), method: 'POST', url: `${TEST_API}/gamespace/${GS}/complete`, body: {} },
      { name: 'register', call: (a) => a.register({ resourceId: 'ws-1', maxMinutes: 60 }), method: 'POST', url: `${TEST_API}/gamespace`, body: { resourceId: 'ws-1', maxMinutes: 60 } },
      { name: 'grade', call: (a) => a.grade({ id: GS, sectionIndex: 0, questions: [] }), method: 'POST', url: `${TEST_API}/gamespace/grade`, body: { id: GS, sectionIndex: 0, questions: [] } },
    ])('$name sends $method $url and adds the session', ({ call, method, url, body }) => {
      const states = recordEmissions(call(api)) as GameState[];

      const req = http.expectOne(url);
      expect(req.request.method).toBe(method);
      expect(req.request.body).toEqual(body);
      req.flush(runningState());

      expect(states).toHaveLength(1);
      expect(states[0].id).toBe(GS);
      expect(states[0].session).toMatchObject({ isDuring: true, countdown: 50 * 60_000 });
      expect(states[0].gameOver).toBe(false);
    });

    /**
     * Verifies: list builds its query string from the search and adds the session and gameOver to every gamespace.
     * Interacts with: GeneratedService.paramify, transform, HttpTestingController.
     * Data: a search with a term and a filter array; one running and one ended gamespace.
     */
    it('lists gamespaces with their sessions', () => {
      const lists = recordEmissions(api.list({ term: 'lab', filter: ['active', 'mine'] }));

      http
        .expectOne(`${TEST_API}/gamespaces?term=lab&filter=active&filter=mine`)
        .flush([runningState(), { id: 'gs-2', startTime: at(-60), endTime: at(-5), expirationTime: at(-5) }]);

      const [list] = lists as Gamespace[][];
      expect(list.map((g) => [g.id, g.session.isDuring, g.gameOver])).toEqual([
        [GS, true, false],
        ['gs-2', false, true],
      ]);
    });

    /**
     * Verifies: gameOver is set once the session window has passed the expiration time, or once the API reports
     * an end time; a gamespace not started yet is not over.
     * Interacts with: GeneratedGamespaceService.transform (no HTTP).
     * Data: game states before, during, expired, and ended early.
     */
    it.each([
      ['not started', { startTime: NOT_SET, endTime: NOT_SET, expirationTime: NOT_SET }, 'isBefore', false],
      ['running', { startTime: at(-10), endTime: NOT_SET, expirationTime: at(50) }, 'isDuring', false],
      ['expired', { startTime: at(-70), endTime: NOT_SET, expirationTime: at(-10) }, 'isAfter', true],
      ['ended early', { startTime: at(-10), endTime: at(-1), expirationTime: at(50) }, 'isDuring', true],
    ])('marks a %s gamespace', (_label, times, flag, gameOver) => {
      const state = api.transform({ id: GS, ...times } as unknown as GameState);

      expect(state.session[flag as 'isBefore' | 'isDuring' | 'isAfter']).toBe(true);
      expect(state.gameOver).toBe(gameOver);
    });
  });

  /**
   * Verifies: getText fetches any URL as text, outside the API root.
   * Interacts with: HttpTestingController.
   * Data: a markdown URL.
   */
  it('fetches text from a URL', () => {
    const texts = recordEmissions(api.getText('https://docs.example/lab.md'));

    const req = http.expectOne('https://docs.example/lab.md');
    expect(req.request.method).toBe('GET');
    expect(req.request.responseType).toBe('text');
    req.flush('# Lab');

    expect(texts).toEqual(['# Lab']);
  });

  /**
   * Verifies: syncGamespaceFavorites loads the favorite ids and publishes them as a set on gamespaceFavorites$.
   * Interacts with: listGamespaceFavorites over HttpTestingController, gamespaceFavorites$.
   * Data: favorites gs-1 and gs-2.
   */
  it('publishes the synced gamespace favorites', () => {
    const favorites = recordEmissions(api.gamespaceFavorites$);
    const synced = recordEmissions(api.syncGamespaceFavorites());

    http.expectOne(`${TEST_API}/gamespace-favorites`).flush([GS, 'gs-2']);

    expect(synced).toEqual([new Set([GS, 'gs-2'])]);
    expect(favorites).toEqual([new Set(), new Set([GS, 'gs-2'])]);
  });
});
