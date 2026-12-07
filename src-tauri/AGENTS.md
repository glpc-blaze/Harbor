# src-tauri/ (Rust shell)

One crate, `harbor` (lib `harbor_lib`). `extensions-module/` and `music-module/` are separate crates with their own `Cargo.lock`, built by `scripts/build-extensions-module.mjs` and `scripts/build-music-module.ps1`; they are not workspace members.

## Commands

- Desktop commands are listed in `src/lib.rs` (`tauri::generate_handler!` inside `desktop_invoke_handler`, which also rejects `games_*` and music commands when those features are off). Android has its own builder and list in `src/mobile.rs` (`generate_handler!` at line 80) and inherits nothing, so add a command to each list that needs it.
- Modules that also build for Android must not reach a desktop-only tauri API (window setters, `tauri::menu`, `tauri::tray`); see the comment at the top of `src/lib.rs`.
- In `Cargo.toml`, `[target.'cfg(desktop)'.dependencies]` silently matches nothing. Spell out `cfg(not(any(target_os = "android", target_os = "ios")))`.
- `build.rs` branches on `CARGO_CFG_TARGET_OS`. Linux panics without libmpv; a macOS release build panics without the staged libmpv closure (`HARBOR_MACOS_LIB_DIR`, from `scripts/macos-bundle-libmpv.py`).

## Processes

- Take a tokio child's pipes through `src/child_pipe.rs` (`take_stdout`/`take_stderr`/`take_stdin`, `output`, `wait_with_output`), never `child.stdout.take()` or `Command::output()`. On Windows tokio reads pipes with blocking calls; std aborts the whole process when one is still pending. `std::process` pipes are safe.
- Every spawned helper goes through `proc_guard::configure_command` (or `configure_std_command`) before spawn and `proc_guard::adopt` after, so it dies with Harbor (PDEATHSIG on Linux, a job object on Windows).

## Generated TypeScript types

- `src/lib/generated/*.ts` is written by ts-rs from Rust argument and reply structs. Each owning module derives `ts_rs::TS` through `#[cfg_attr(test, ...)]` and has an `export_bindings` test that calls `ipc_bindings::check`, which fails when the file is stale. After changing such a struct, run `HARBOR_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml --lib export_bindings` and commit both sides; never edit the files by hand.
- Build the `args` object as the generated type before `invoke`, so a renamed Rust field fails the typecheck. `#[serde(default)]` fields carry `#[ts(optional = nullable)]` and `u64`/`usize` carry `#[ts(type = "number")]`.
- Replies that relay another process's or API's JSON read through the lenient readers (`src/games/lenient.rs`), so a field of the wrong JSON type becomes its default instead of a command error.

## Features and bundled inputs

- Default features: `games`, `plugins`, `music`, `music-legacy-metadata`, `music-legacy-spotify-player`. `asr-whisper` (added by `scripts/tauri-args.mjs` on Windows) implies `silero-vad`, which links `ort` for `src/subsync/vad_silero.rs`.
- `externalBin` (`binaries/yt-dlp|ffmpeg|ffprobe-<triple>`), `libmpv/libmpv-2.dll`, `vcruntime/` and `resources/capstan/` come from `pnpm run setup` and are gitignored.
- Config overlays: `tauri.windows.conf.json` (libmpv, VC++ runtime, `mpv.exe`), `tauri.linux-system.conf.json` (system ffmpeg and yt-dlp), `tauri.android.conf.json` (`pnpm build:tv`), `tauri.flatpak.conf.json` (the Flatpak manifest's offline `--no-bundle` build: no sidecars, frontend built through node since the sandbox has no pnpm on PATH). `createUpdaterArtifacts` is false; the release workflow signs updater archives itself.
- `[patch.crates-io]` patches `librespot-core` and `librqbit` from `vendor/`; read the comments in `Cargo.toml` before bumping either.

## Tests

- Tests are inline `#[cfg(test)]` modules or sibling `*_tests.rs`; `tests/` holds only fixtures.
- Without `pnpm run setup`, set `TAURI_CONFIG='{"bundle":{"externalBin":[],"resources":[]}}'` (CI does) for `cargo check` and `cargo test`.
- `games::` tests need `HARBOR_GAME_TEST_ROOT` pointing at an empty folder and `--test-threads=1`, since they take process-global locks. On Windows the test exe also needs `libmpv-2.dll` on `PATH`.
