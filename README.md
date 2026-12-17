# Topomojo Ui Apps

## Documentation

TopoMojo is part of the [Crucible](https://cmu-sei.github.io/crucible/) framework. We maintain comprehensive documentation for all Crucible apps, including Topomojo, there. [Check it out!](https://cmu-sei.github.io/crucible/topomojo)

## Unit tests

The unit tests run on [Vitest](https://vitest.dev) through Angular's `@angular/build:unit-test` builder, in jsdom, with zone change detection like the apps. `ng test` runs both projects (`topomojo-work` and `topomojo-launchpoint`). They need Node 24, which CI and the dev container use, or Node 22.15 or later on the 22 line (work's test setup uses `module.registerHooks`).

| Script | What it does |
| --- | --- |
| `npm test` | Runs every spec once. |
| `npm run test:watch` | Watches both projects side by side and reruns the specs on change. |
| `npm run test:coverage` | Runs every spec once with coverage, per project, into `coverage/<project>`; fails below the `coverageThresholds` in `angular.json`. |

Run one project or one spec with `npx ng test topomojo-work --watch=false --include='**/pager.component.spec.ts'`.

Test helpers live in `projects/topomojo-work/src/app/test-utils/`; launchpoint has its own `render-component.ts` and `default-test-providers.ts` in `projects/topomojo-launchpoint/src/app/test-utils/` and uses the rest from work's folder.

- `render-component.ts` renders a component with the project's default providers (`default-test-providers.ts`), forms and an empty router. Every API service and every app service that reaches the network, the browser or a timer is an `unstubbed()` placeholder there: a test passes a typed stub for what it uses (`satisfies ApiStub<WorkspaceService>` from `api-stub.ts`, `satisfies Pick<NotificationService, ...>`), and a placeholder that is touched throws an error naming the member.
- `signed-in-user.ts` provides the real `UserService` over a stubbed `AuthService` and `ProfileService.register`, for tests of what each role sees.
- `fake-hub-connection.ts` replaces the SignalR connection; `activated-route.ts`, `record-emissions.ts`, `unhandled-rx-errors.ts` and `file-list.ts` are small shared helpers.
- Fakes for what jsdom can't run, one file each: `fake-monaco-editor.ts` (the Monaco editor component and editor), `fake-console.ts` (the Console Forge console), `pico-css-fetch.ts`, `resize-observer.ts`, `css-supports.ts`, `element-scroll.ts`, `object-url.ts` and `window-errors.ts`.

`vitest.config.ts` and each project's `src/test-setup.ts` hold the shared runner settings; the setup file fails any test that logs `console.error`. Work's `test` target also loads these setup files for what jsdom or the test build lacks:

- `joypixels.ts`: puts `emoji-toolkit` on `globalThis.joypixels`, which the app loads as a global script and ngx-markdown's `emoji` attribute reads.
- `match-media.ts`: a `window.matchMedia` fake (`ThemeService` reads the OS color scheme).
- `novnc-resolve.ts`: a Node resolve hook for the one extensionless import in `@cmusei/console-forge` (`@novnc/novnc/lib/rfb`), which Node's ESM loader rejects.
