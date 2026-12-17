// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, expect, it } from 'vitest';
import { CamelspacePipe } from './camelspace.pipe';

describe('CamelspacePipe', () => {
  /**
   * Verifies: a space goes before each capital that follows a lowercase letter or digit.
   * Interacts with: nothing.
   * Data: camel-case, digit-then-capital, all-caps and single-word values.
   */
  it.each([
    ['NestedVirtualization', 'Nested Virtualization'],
    ['isoFile2Name', 'iso File2 Name'],
    ['vm1Ready', 'vm1 Ready'],
    ['ABC', 'ABC'],
    ['plain', 'plain'],
  ])('turns %s into %s', (value, expected) => {
    expect(new CamelspacePipe().transform(value)).toBe(expected);
  });
});
