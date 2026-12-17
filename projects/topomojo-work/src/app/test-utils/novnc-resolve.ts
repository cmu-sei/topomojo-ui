// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root for license information.

// A setupFiles entry. @cmusei/console-forge imports '@novnc/novnc/lib/rfb'
// without its extension, which a bundler accepts and Node's ESM loader does
// not (the unit-test builder hands node_modules to Node untouched). This
// resolve hook adds the extension for that one specifier, in each test worker,
// before any spec loads Console Forge. It changes nothing on disk.
import { registerHooks } from 'node:module';

const key = Symbol.for('topomojo.novncResolveHook');
const registry = globalThis as { [key]?: boolean };

if (!registry[key]) {
  registry[key] = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      return nextResolve(
        specifier === '@novnc/novnc/lib/rfb' ? '@novnc/novnc/lib/rfb.js' : specifier,
        context,
      );
    },
  });
}
