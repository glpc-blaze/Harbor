# AGENTS.md

## Task Completion Requirements

- Run `pnpm run check` (`vp check`) for files changed by the task before considering it complete.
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

- The app reads `https://github.com/HarborCommunity/Harbor/releases/latest/download/latest.json` (`plugins.updater.endpoints`, `LATEST_MANIFEST_URL` in `src/lib/updater/release-links.ts`), so only a published, non-draft, non-prerelease release marked latest reaches users. A latest release without `latest.json` reads as up to date: the plugin's `ReleaseNotFound` error is matched by `RELEASE_NOT_FOUND` in `src/lib/updater/use-update.ts`, and every other check error is still shown.
- macOS and the Linux AppImage install the Tauri update in place. A Shipyard-managed Windows install stages the installer from the manifest's `installer.windows-x86_64` block (`src/lib/updater/latest-release.ts`). On Linux only an AppImage (`APPIMAGE` set, `appImage` in `handoff_probe`) shows the updater; `.deb` and Flatpak installs update through their package manager.

## Releases

- A maintainer's `v*` tag runs `.github/workflows/tauri-build.yml`: it builds the Windows Shipyard installer, both macOS dmgs with their updater archives, a `.deb` plus AppImage for Linux x86_64 (`ubuntu-24.04`) and arm64 (`ubuntu-24.04-arm`), then creates the GitHub release (or fills one written by hand) and uploads `latest.json`. Both Linux legs and macOS Intel are `continue-on-error`, so a failed one leaves its files out of the release instead of blocking it.
- The `.deb` links whichever libmpv soname the runner's `libmpv-dev` provides, so the Linux builds run on Ubuntu 24.04 (`libmpv.so.2`) and depend on `libmpv2` and `libc6 (>= 2.39)` (`bundle.linux.deb.depends`); a 22.04 runner links `libmpv.so.1`, which 24.04 and later lack. Raise the `libc6` floor with the runner. Check a built package with `dpkg-deb -I` and `readelf -d`.
- Every Linux job that runs `apt-get` first rewrites `azure.archive`/`azure.ports.ubuntu.com` to the main Ubuntu archive in the runner's sources and in `/etc/apt/apt-mirrors.txt`, since the Azure mirror can stop resolving for hours; add the same `sed` line to any new job that installs packages.
- `latest.json` (`scripts/updater-manifest.mjs`) carries every updater signature inline plus an `installer` block for managed Windows installs. The tag's version must equal `src-tauri/tauri.conf.json`.
- Updater artifacts are signed with the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets; their public half is `plugins.updater.pubkey`. A tag build without the key fails.
- `scripts/release-beta.ps1` (`pnpm release:beta`/`release:stable`) only builds, verifies and signs a Shipyard installer locally for testing; nothing uploads to harborcommunity.site.

## Project Snapshot

Harbor is a cross-platform Stremio client built with Tauri 2, React, TypeScript, Rust, and libmpv.

The frontend owns the interface and user interactions. Rust owns native integrations, playback, operating-system behavior, and performance-sensitive work.

## Core Priorities

- Correctness and reliability.
- Smooth playback and responsive navigation.
- Consistent behavior across Windows, macOS, Linux, and TV-style input.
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

- `src/`: React and TypeScript application.
- `src/components/`: Reusable interface components.
- `src/hooks/`: Shared React behavior.
- `src/lib/`: Framework-independent TypeScript utilities.
- `src/router/`: TanStack Router shell and view/path synchronization.
- `src-tauri/`: Tauri application and native Rust integrations.
- `src-tauri/src/`: Native commands, playback, window management, and platform-specific code.
- Take a tokio child's pipes through `src-tauri/src/child_pipe.rs` (`take_stdout`/`take_stderr`/`take_stdin`, `output`, `wait_with_output`), never `child.stdout.take()` or `Command::output()`: on Windows tokio reads them with blocking calls that can abort the whole process. `std::process` pipes are safe.
- `harbor-core/`: Shared Rust stream parsing and ranking logic.
- `src/lib/generated/` holds TypeScript types generated from Rust command arguments and replies with ts-rs (a dev-dependency, so the shipped binary is unchanged): `diagnostics-ipc.ts`, `fetch-ipc.ts` (`harbor_upload`), `media-server-ipc.ts`, `stream-proxy-ipc.ts`, `subtitle-credentials-ipc.ts`, `games-requests-ipc.ts` (the games commands' request structs, from `src/games/mod.rs`; several are named `Request` in Rust and get a distinct TS name with `ts(rename)`), `games-pokemon-ipc.ts`, `games-modrinth-ipc.ts` (`games_pokemon`, `games_modrinth` and `games_minecraft_catalog` replies, from `src/games/mod.rs`; read through the lenient readers in `src/games/lenient.rs`, so a field of the wrong JSON type arrives as its default) and `cast-ipc.ts` (`cast_load`'s `CastLoadArgs` with the `CastOptions`, `CastSub` and `CastSubStyle` it takes, from `src/cast.rs`). Each owning Rust module derives `ts_rs::TS` through `#[cfg_attr(test, ...)]` and has an `ipc_tests::export_bindings` test that hands its declarations to `ipc_bindings::check`, which fails when the file is stale. After changing one of those structs, regenerate with `HARBOR_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml --lib export_bindings` and commit both sides; never edit the files by hand. Build the `args` object as the generated type before `invoke`, so a renamed Rust field fails the typecheck. Fields with `#[serde(default)]` carry `#[ts(optional = nullable)]` and `u64`/`usize` carry `#[ts(type = "number")]` (`ts(optional, type = "number")` on an `Option` inside an `optional_fields` struct, since a field-level `type` drops the struct default), so the type matches what the frontend may send.
- The Stremio session lives in localStorage as `harbor.auth.<profile>`, which many modules read synchronously, so it is not a secret-store key. Write or remove it only through `writeStremioSession` (`src/lib/stremio-session.ts`), which mirrors it into `secrets.json` as `harbor.stremio.session.v1.<profile>`; `restoreStremioSessions` copies the mirror back at boot for roster profiles after the WebView data is wiped. The mirror never goes into backups.

Keep business logic outside React components when it can be expressed as a reusable module.

## Playback

- Treat mpv as the source of truth for playback state.
- Keep the React interface synchronized through events rather than assumptions.
- Avoid blocking work inside mpv callbacks.
- Preserve playback behavior on every supported platform.
- Do not mix platform-specific window logic with general playback logic.

## Navigation and Input

- Focus and activation are separate actions.
- Keyboard, remote, and gamepad navigation must behave consistently.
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
