// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

// A setupFiles entry. The app loads emoji-toolkit as a global script
// (angular.json "scripts"), which the unit-test build ignores, and
// ngx-markdown's `emoji` attribute reads `globalThis.joypixels`. This puts
// the same library on the global before any spec loads.
import joypixels from 'emoji-toolkit';

(globalThis as { joypixels?: unknown }).joypixels = joypixels;
