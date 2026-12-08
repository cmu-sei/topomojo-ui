// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ChallengeEditService } from './challenge-edit.service';

describe('ChallengeEditService', () => {
  /**
   * Verifies: the service is provided in root and has no dependencies (it holds no logic today).
   * Interacts with: the root injector.
   * Data: none.
   */
  it('is provided in root', () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(ChallengeEditService)).toBeInstanceOf(ChallengeEditService);
  });
});
