// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { getDefaultProviders, TEST_API } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import { ConsoleService } from './console.service';

describe('ConsoleService', () => {
  let api: ConsoleService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: getDefaultProviders([ConsoleService]) });
    api = TestBed.inject(ConsoleService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /**
   * Verifies: getByName requests api/console/{id}/{name}, a route the API does not serve (current behavior; no
   * code calls it).
   * Interacts with: the real ConsoleService and GeneratedConsoleService over HttpTestingController.
   * Data: gamespace gs-1, VM kali.
   */
  it('requests the console by name from api/console (current behavior)', () => {
    const responses = recordEmissions(api.getByName('gs-1', 'kali'));

    // Current behavior; see the defects list.
    const req = http.expectOne(`${TEST_API}/console/gs-1/kali`);
    expect(req.request.method).toBe('GET');
    req.flush({ id: 'vm-1' });

    expect(responses).toEqual([{ id: 'vm-1' }]);
  });
});
