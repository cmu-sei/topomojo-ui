// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ChallengeFormService } from './challenge-form.service';

describe('ChallengeFormService', () => {
  /**
   * Verifies: the service is provided in root.
   * Interacts with: the root injector.
   * Data: none.
   */
  it('is provided in root', () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(ChallengeFormService)).toBeInstanceOf(ChallengeFormService);
  });
});
