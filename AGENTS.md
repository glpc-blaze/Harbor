# AGENTS.md

Folder notes: `src/AGENTS.md`, `src/lib/i18n/AGENTS.md`, `src/views/settings/AGENTS.md`, `src/views/big-picture/AGENTS.md`, `src/views/player/AGENTS.md`, `src-tauri/AGENTS.md`, `harbor-core/AGENTS.md` and `tests/AGENTS.md`. Read the one for the folder you change.

## Commands

- Install with pnpm (`packageManager: pnpm@11.9.0`). `pnpm run setup` fetches yt-dlp, ffmpeg, ffprobe, libmpv, mpv, the VC++ runtime and fonts and stages capstan; a fresh clone needs it before `pnpm tauri dev` or `pnpm tauri build`.
- `pnpm dev` runs Vite on `127.0.0.1:1420` with `strictPort`; `pnpm tauri dev` runs the desktop app. `src-tauri/` is outside the Vite watcher.
- One test file: `node --import ./scripts/node-test-environment.mjs --experimental-loader ./scripts/node-test-loader.mjs --test tests/<name>.test.ts`. `pnpm test` runs every `tests/*.test.{ts,tsx,mjs}`.
- `vp` (Vite+) is not a dependency. CI pins `vite-plus` 1.5.1 (`.github/workflows/ci.yml`), so run it as `pnpm dlx --package=vite-plus@1.5.1 vp fmt --check <files>` and `... vp check --no-fmt <files>`. The pre-commit hook (`.vite-hooks/pre-commit`) runs `vp staged`.
- Code Quality (`ci.yml`) on every PR: format and lint on the changed files only, then `vp run typecheck` and `vp run test` on everything. Its Native job runs `cargo check` and `cargo test -- --test-threads=1` only when `src-tauri/`, `harbor-core/`, `src/lib/generated/` or `ci.yml` changed, so a green run on a frontend PR says nothing about Rust.
- `app-build.yml` (full builds without installers) runs only on pushes to `main` and by hand, never on PRs. To build a branch on all three platforms, run it with `gh workflow run app-build.yml --ref <branch>`.

## Task Completion Requirements

- Run `vp fmt --check` and `vp check --no-fmt` (as above) on the files changed by the task before considering it complete.
- Run `pnpm run typecheck` (`tsc --noEmit -p tsconfig.json`) after TypeScript changes.
  Never use `tsc -b` for a typecheck. It emits `vite.config.js` and `vite.config.d.ts`
  (both gitignored) and writing them restarts the dev server, killing hot reload.
  `tsc -b` belongs only in the `build` scripts, where emitting is intended.
- Run `cargo check --manifest-path src-tauri/Cargo.toml` after Rust changes.
- Run `pnpm tauri:build:linux-system` (`tauri build --config src-tauri/tauri.linux-system.conf.json`) to build the full Linux binary.
- Test platform-specific changes on the affected platform when possible.
- Do not leave warnings or errors introduced by the task unresolved.
- If a repository-wide check fails on untouched files, record the baseline and do not reformat or refactor unrelated files.
  Current formatting baseline: only generated and vendored content (`.json`, `public/`, `src/assets/`, `android-extension-compat/spec/`, `installer/ui/assets/`, `flatpak/`, `src-tauri/vendor/`, `src/lib/generated/`) is unformatted; the CI format gate skips those paths.

## Updates

- The app reads `https://github.com/HarborCommunity/Harbor/releases/latest/download/latest.json` (`plugins.updater.endpoints`, `LATEST_MANIFEST_URL` in `src/lib/updater/release-links.ts`), so only a published, non-draft, non-prerelease release marked latest reaches users. A latest release without `latest.json` reads as up to date: the plugin's `ReleaseNotFound` error is matched by `RELEASE_NOT_FOUND` in `src/lib/updater/use-update.ts`; every other check error is still shown.
- macOS and the Linux AppImage install the Tauri update in place. A Shipyard-managed Windows install stages the installer from the manifest's `installer.windows-x86_64` block (`src/lib/updater/latest-release.ts`). On Linux only an AppImage (`APPIMAGE` set, `appImage` in `handoff_probe`) shows the updater; `.deb` and Flatpak installs update through their package manager.

## Releases

- A maintainer's `v*` tag runs `.github/workflows/tauri-build.yml`: it builds the Windows Shipyard installer, both macOS dmgs with their updater archives, a `.deb` plus AppImage for Linux x86_64 (`ubuntu-24.04`) and arm64 (`ubuntu-24.04-arm`), then creates the GitHub release (or fills one written by hand) and uploads `latest.json`. Both Linux legs and macOS Intel are `continue-on-error`, so a failed one leaves its files out of the release instead of blocking it.
- The `.deb` links whichever libmpv soname the runner's `libmpv-dev` provides, so the Linux builds run on Ubuntu 24.04 (`libmpv.so.2`) and depend on `libmpv2` and `libc6 (>= 2.39)` (`bundle.linux.deb.depends`); a 22.04 runner links `libmpv.so.1`, which 24.04 and later lack. Raise the `libc6` floor with the runner. Check a built package with `dpkg-deb -I` and `readelf -d`.
- Every Linux job that runs `apt-get` first rewrites `azure.archive`/`azure.ports.ubuntu.com` to the main Ubuntu archive in the runner's sources and in `/etc/apt/apt-mirrors.txt`, since the Azure mirror can stop resolving for hours; add the same `sed` line to any new job that installs packages.
- `latest.json` (`scripts/updater-manifest.mjs`) carries every updater signature inline plus an `installer` block for managed Windows installs. The tag's version must equal `src-tauri/tauri.conf.json`.
- Updater artifacts are signed with the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets; their public half is `plugins.updater.pubkey`. A tag build without the key fails.
- `scripts/release-beta.ps1` (`pnpm release:beta`/`release:stable`) only builds, verifies and signs a Shipyard installer locally for testing; nothing uploads to harborcommunity.site.

## Project Snapshot

Harbor is a cross-platform Stremio client built with Tauri 2, React, TypeScript, Rust and libmpv.

The frontend owns the interface and user interactions. Rust owns native integrations, playback, operating-system behavior and performance-sensitive work.

## Core Priorities

- Correctness and reliability.
- Smooth playback and responsive navigation.
- Consistent behavior across Windows, macOS, Linux and TV-style input.
- Simple and maintainable code.

When trade-offs are required, prefer predictable behavior over clever or temporary solutions.

## Maintainability

- Inspect existing code before adding new abstractions.
- Reuse shared logic instead of duplicating it.
- Keep components focused and reasonably small.
- Keep platform-specific behavior isolated.
- Fix root causes instead of adding local workarounds.
- Do not perform unrelated refactors.

## Architecture

```
src/                 React + TypeScript app (see src/AGENTS.md)
  lib/               framework-independent modules; lib/generated/ is ts-rs output, never hand-edited
  views/             one file or folder per screen; settings/, big-picture/, player/ have their own notes
  components/        shared UI; components/player/ is the transport and menus
  chrome/            sidebars, top bars, window controls
src-tauri/           Tauri shell, mpv, casting, games, music (see src-tauri/AGENTS.md)
harbor-core/         Rust trust/score/rank, linked by src-tauri (see harbor-core/AGENTS.md)
installer/           Harbor Shipyard, the Windows installer (`pnpm shipyard`)
android-extension-compat/  capstan extension runtime, staged by scripts/capstan-stage.mjs
tests/               flat Node test suite (see tests/AGENTS.md)
```

- Navigation is a custom view stack in `src/lib/view.tsx` (`ViewProvider`, `useView`, `useViewActions`, `useScrollMemory`); there is no router and no React Query. Data comes through `safeFetch` (`src/lib/safe-fetch.ts`) and module stores in `src/lib/`.
- Every HTML entry has its own boot file: `index.html` → `src/main.tsx` (desktop; also the PiP, modal, HDR overlay, DJ deck and captions windows, picked by query or window label), `index-tv.html` → `src/main-tv.tsx` (Android TV, Big Picture only), `tray.html` → `src/tray-main.tsx`, `retro-player.html` → `src/retro-main.tsx`. `main.tsx` must never import `main-tv.tsx`.

Keep business logic outside React components when it can be expressed as a reusable module.

## Playback

- Treat mpv as the source of truth for playback state.
- Keep the React interface synchronized through events rather than assumptions.
- Avoid blocking work inside mpv callbacks.
- Preserve playback behavior on every supported platform.
- Do not mix platform-specific window logic with general playback logic.

## Navigation and Input

- Focus and activation are separate actions.
- Keyboard, remote and gamepad navigation must behave consistently.
- Focusing an input must not start editing it.
- Inputs become editable only after explicit activation.
- Preserve the user's configured hotkeys.

## Reference Repositories

Use these repositories as implementation references:

- Stremio protocol and application behavior: <https://github.com/Stremio/stremio-core>
- mpv lifecycle and desktop playback: <https://github.com/jellyfin/jellyfin-desktop>
- Tauri and libmpv integration: <https://github.com/MaxMB15/MaxVideoPlayer>

Use references to understand established patterns. Do not copy large implementations or introduce incompatible architecture.

## Working Rules

- Read the relevant files before making changes.
- Follow the existing naming and code style.
- Keep changes limited to the requested task.
- Preserve backward compatibility unless explicitly asked otherwise.
- Do not silently change user-facing behavior.
- Add comments only when they explain a non-obvious decision.
- Never expose secrets, tokens, private URLs, or user data.
