# tests/ (Node test suite)

Flat `tests/<topic>.test.{ts,tsx,mjs}`, run by `pnpm test` through `scripts/node-test-loader.mjs` (resolves `@/` to `src/`, extensionless imports, image and CSS imports; gives `import.meta.env` `{ MODE: "test", DEV: false, PROD: false }`) and `scripts/node-test-environment.mjs`. The single-file command is in the root `AGENTS.md`.

## Layout

- The glob covers the top level only: a test in a subfolder never runs. `tests/helpers/` and `tests/fixtures/` are support folders; `tests/_*.ts` are stubs (`_localstorage-stub.ts`, `_indexeddb-stub.ts`) that install a global only if missing, so import them before the module under test reads `localStorage` or `indexedDB`.
- Name a new file after the family it joins (`player-*`, `cw-*`, `games-*`, `music-*`, `hotkey-*`, `settings-*`, ...).
- Two colocated tests sit outside the glob (`src/lib/providers/tmdb/*.test.ts`) and run only when named.

## Harnesses

- `helpers/hook-harness.ts` (`hookHarness(file, exportName, mocks)`, `flushPromises`) runs a hook from source with mocked imports. Others: `mpv-bridge-harness.ts`, `playback-persistence-harness.ts` (`use-resume-autosave`), `subtitle-memory-harness.ts`, `text-sync-harness.ts`, `picker-dom.tsx`, `modern-picker.tsx`. Reuse one before writing new mocks.
- These harnesses (and many single tests) evaluate the source with a mock `require` that allows only listed imports. A new import in the module under test fails them with `Unexpected import` or `Unexpected dependency` until the mock gets an entry; `git grep` the module path in `tests/` when adding an import.
- About 150 tests read source files and match text (a marker present or absent). Renaming the matched text fails them with a "did not match" style error; `git grep` the old text in `tests/` before renaming.

## Writing tests

- Run the code: a real import through the loader, or a harness for hooks and modules with awkward imports. Don't add new `readFileSync` + regex checks on TypeScript source.
- Never assert on real elapsed time; files run in parallel. Use `t.mock.timers` or pass a fake `setTimeout`.
- Never pin UI wording; assert translation keys, roles, props and calls.
- Prove a new test can fail: break the code it covers, see it go red, restore.
- `hotkey-bindings.test.ts` checks every pair of live default bindings, so a new default key must not collide.
