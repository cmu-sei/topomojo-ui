// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect } from 'vitest';
import { readHardware, writeHardware } from './template-hardware';

const legacy = JSON.stringify({
  Name: 'win11',
  GuestSettings: [
    { Key: 'firmware', Value: 'efi' },
    { Key: 'vhv.enable', Value: 'TRUE' },
    { Key: 'guestinfo.keep', Value: 'me' }
  ]
});

describe('template hardware settings', () => {
  /**
   * Verifies: readHardware reports BIOS without nested virtualization for an empty Detail.
   * Interacts with: readHardware.
   * Data: Detail "{}" and "".
   */
  it('defaults to BIOS without nested virtualization', () => {
    expect(readHardware('{}')).toEqual({ firmware: 'bios', nestedVirtualization: false });
    expect(readHardware('')).toEqual({ firmware: 'bios', nestedVirtualization: false });
  });

  /**
   * Verifies: readHardware reads firmware and vhv.enable from legacy GuestSettings entries.
   * Interacts with: readHardware.
   * Data: GuestSettings firmware=efi and vhv.enable=TRUE.
   */
  it('reads legacy GuestSettings entries', () => {
    expect(readHardware(legacy)).toEqual({ firmware: 'efi', nestedVirtualization: true });
  });

  /**
   * Verifies: top-level Firmware and NestedVirtualization take precedence over legacy GuestSettings entries.
   * Interacts with: readHardware.
   * Data: legacy efi/TRUE entries with top-level Firmware bios and NestedVirtualization false.
   */
  it('lets top-level settings win over legacy entries', () => {
    const detail = JSON.stringify({ ...JSON.parse(legacy), Firmware: 'bios', NestedVirtualization: false });
    expect(readHardware(detail)).toEqual({ firmware: 'bios', nestedVirtualization: false });
  });

  /**
   * Verifies: readHardware matches the top-level keys and the firmware value regardless of case.
   * Interacts with: readHardware.
   * Data: lower-case firmware "EFI" and nestedvirtualization true.
   */
  it('reads top-level settings case-insensitively', () => {
    expect(readHardware('{ "firmware": "EFI", "nestedvirtualization": true }'))
      .toEqual({ firmware: 'efi', nestedVirtualization: true });
  });

  // The Guest Settings box prefixes keys, and the API never honored guestinfo.firmware.
  /**
   * Verifies: a guestinfo.firmware GuestSettings entry does not set the firmware.
   * Interacts with: readHardware.
   * Data: GuestSettings guestinfo.firmware=efi.
   */
  it('ignores guestinfo.firmware', () => {
    const detail = '{ "GuestSettings": [ { "Key": "guestinfo.firmware", "Value": "efi" } ] }';
    expect(readHardware(detail)?.firmware).toBe('bios');
  });

  // The API matches vhv.enable by substring in the Guest Settings box too.
  /**
   * Verifies: a vhv.enable=true line in the Guest Settings text enables nested virtualization; false and commented lines do not.
   * Interacts with: readHardware with its guestinfo argument.
   * Data: guestinfo with a comment and vhv.enable=TRUE, then vhv.enable=false, then #vhv.enable=true.
   */
  it('reads vhv.enable=true typed in the Guest Settings box', () => {
    expect(readHardware('{}', '# note\nvhv.enable=TRUE')?.nestedVirtualization).toBe(true);
    expect(readHardware('{}', 'vhv.enable=false')?.nestedVirtualization).toBe(false);
    expect(readHardware('{}', '#vhv.enable=true')?.nestedVirtualization).toBe(false);
  });

  /**
   * Verifies: a top-level NestedVirtualization false wins over vhv.enable=true in the Guest Settings text.
   * Interacts with: readHardware with its guestinfo argument.
   * Data: Detail NestedVirtualization false; guestinfo vhv.enable=true.
   */
  it('lets a top-level NestedVirtualization win over the Guest Settings box', () => {
    expect(readHardware('{ "NestedVirtualization": false }', 'vhv.enable=true')?.nestedVirtualization).toBe(false);
  });

  /**
   * Verifies: readHardware returns null when the Detail is not valid JSON.
   * Interacts with: readHardware.
   * Data: Detail "{ not json".
   */
  it('returns null for invalid JSON', () => {
    expect(readHardware('{ not json')).toBeNull();
  });

  /**
   * Verifies: writeHardware sets top-level Firmware, keeps the other keys and removes only the legacy firmware entry.
   * Interacts with: writeHardware.
   * Data: legacy Detail with firmware, vhv.enable and guestinfo.keep entries; firmware efi.
   */
  it('writes a setting and drops only its legacy entry', () => {
    const out = JSON.parse(writeHardware(legacy, 'firmware', 'efi'));

    expect(out.Firmware).toBe('efi');
    expect(out.Name).toBe('win11');
    expect(out.GuestSettings).toEqual([
      { Key: 'vhv.enable', Value: 'TRUE' },
      { Key: 'guestinfo.keep', Value: 'me' }
    ]);
  });

  /**
   * Verifies: writeHardware sets top-level NestedVirtualization and removes only the legacy vhv.enable entry.
   * Interacts with: writeHardware.
   * Data: legacy Detail; nestedVirtualization false.
   */
  it('writes nested virtualization and drops its legacy entry', () => {
    const out = JSON.parse(writeHardware(legacy, 'nestedVirtualization', false));

    expect(out.NestedVirtualization).toBe(false);
    expect(out.GuestSettings.map((s: any) => s.Key)).toEqual(['firmware', 'guestinfo.keep']);
  });

  /**
   * Verifies: writeHardware updates an existing key in its own casing rather than adding a PascalCase copy.
   * Interacts with: writeHardware.
   * Data: Detail with lower-case firmware bios; firmware efi.
   */
  it('reuses an existing key instead of adding a second casing', () => {
    const out = JSON.parse(writeHardware('{ "firmware": "bios" }', 'firmware', 'efi'));

    expect(out).toEqual({ firmware: 'efi' });
  });

  /**
   * Verifies: writeHardware throws when the Detail is not valid JSON.
   * Interacts with: writeHardware.
   * Data: Detail "{ not json".
   */
  it('throws on invalid JSON', () => {
    expect(() => writeHardware('{ not json', 'firmware', 'efi')).toThrow();
  });
});
