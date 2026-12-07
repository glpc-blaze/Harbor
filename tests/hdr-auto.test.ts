// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  HDR_MODE_FLAGS,
  autoHdrToSdr,
  hdrAutoSelected,
  hdrModeOf,
  startsLineFree,
  withHdrToSdr,
  type HdrMode,
} from "../src/lib/player/hdr-mode.ts";
import {
  DISPLAY_HDR_FIRST_READ_MS,
  DISPLAY_HDR_POLL_MS,
  createDisplayHdrWatch,
  type DisplayHdrTarget,
} from "../src/lib/player/display-hdr.ts";
import { DEFAULT } from "../src/lib/settings/defaults.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const saved = (mode: HdrMode) => ({ ...DEFAULT, ...HDR_MODE_FLAGS[mode] });

test("Automatic is off by default and each HDR choice reads back as itself", () => {
  assert.equal(DEFAULT.playerHdrAuto, false);
  assert.equal(hdrModeOf(DEFAULT), "sdr");
  for (const mode of ["sdr", "auto", "hdrWindow", "hdrEmbedded"] as const) {
    assert.equal(hdrModeOf(saved(mode)), mode);
    // Picking any choice writes the automatic flag, so leaving Automatic turns it off.
    assert.equal(HDR_MODE_FLAGS[mode].playerHdrAuto, mode === "auto");
  }
});

test("Automatic rides on the embedded true HDR flags and exists on Windows only", () => {
  const { playerHdrAuto: _auto, ...embedded } = HDR_MODE_FLAGS.hdrEmbedded;
  const { playerHdrAuto: _on, ...auto } = HDR_MODE_FLAGS.auto;
  assert.deepEqual(auto, embedded);
  assert.equal(hdrAutoSelected(saved("auto"), true), true);
  assert.equal(hdrAutoSelected(saved("auto"), false), false);
  for (const mode of ["sdr", "hdrWindow", "hdrEmbedded"] as const) {
    assert.equal(hdrAutoSelected(saved(mode), true), false);
  }
  // A manual choice wins even when the automatic flag was left behind.
  assert.equal(hdrAutoSelected({ ...saved("auto"), playerHdrToSdr: true }, true), false);
  assert.equal(hdrAutoSelected({ ...saved("auto"), playerHdrOpaqueWindow: true }, true), false);
});

test("Automatic follows the display, and an unread display never changes a running picture", () => {
  assert.equal(autoHdrToSdr(true, null, false), false);
  assert.equal(autoHdrToSdr(false, null, false), true);
  assert.equal(autoHdrToSdr(null, null, false), null, "a new player waits for the first read");
  assert.equal(autoHdrToSdr(null, false, false), false);
  assert.equal(autoHdrToSdr(null, true, false), true);
  assert.equal(autoHdrToSdr(true, true, false), false, "HDR was turned on: true HDR");
  assert.equal(autoHdrToSdr(false, false, false), true, "HDR was turned off: tone mapping");
});

test("a player that started line-free and tone-mapped keeps tone mapping", () => {
  const settings = { ...saved("auto"), playerMpvEmbed: true, playerD3d11Flip: true };
  assert.equal(startsLineFree(settings, true), true);
  assert.equal(startsLineFree(settings, false), false, "it started in true HDR");
  assert.equal(startsLineFree({ ...settings, playerD3d11Flip: false }, true), false);
  assert.equal(startsLineFree({ ...settings, playerMpvEmbed: false }, true), false);
  for (const display of [true, false, null]) {
    assert.equal(autoHdrToSdr(display, true, true), true);
  }
  // mpv.rs is where the start decides it: the rule here mirrors that line.
  assert.match(
    read("src-tauri/src/mpv.rs"),
    /if args\.d3d11_flip\.unwrap_or\(false\) && args\.hdr_to_sdr\.unwrap_or\(false\) \{\s*set\("d3d11-flip", "no"\);/,
  );
});

test("Automatic on an SDR display is the Tonemap to SDR choice, on an HDR display True HDR, embedded", () => {
  const auto = saved("auto");
  const onHdr = withHdrToSdr(auto, false);
  assert.equal(onHdr, auto, "the saved settings themselves");
  assert.equal(onHdr.playerHdrStage, "auto");
  const onSdr = withHdrToSdr(auto, true);
  assert.notEqual(onSdr, auto);
  assert.equal(onSdr.playerHdrToSdr, true);
  assert.equal(auto.playerHdrToSdr, false, "the saved settings are not written");
  assert.deepEqual({ ...onSdr, playerHdrToSdr: false }, auto);
});

const MAIN: DisplayHdrTarget = { embed: true, monitor: null };
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

function watchHarness(initial: boolean | Promise<boolean> = false) {
  let display: boolean | Promise<boolean> = initial;
  const reads: DisplayHdrTarget[] = [];
  const intervals = new Set<{ fn: () => void; ms: number }>();
  const timeouts = new Set<{ fn: () => void; ms: number }>();
  let changed: (() => void) | null = null;
  let unlistened = 0;
  const watch = createDisplayHdrWatch({
    read: async (target) => {
      reads.push(target);
      return display;
    },
    onChangeHint: async (handler) => {
      changed = handler;
      return () => {
        unlistened++;
      };
    },
    every: (fn, ms) => {
      const timer = { fn, ms };
      intervals.add(timer);
      return () => intervals.delete(timer);
    },
    after: (fn, ms) => {
      const timer = { fn, ms };
      timeouts.add(timer);
      return () => timeouts.delete(timer);
    },
  });
  const seen: Array<boolean | null> = [];
  return {
    watch,
    reads,
    intervals,
    timeouts,
    seen,
    unlistened: () => unlistened,
    set: (value: boolean | Promise<boolean>) => {
      display = value;
    },
    listen: () => watch.subscribe(() => seen.push(watch.get())),
    poll: () => {
      for (const timer of intervals) timer.fn();
    },
    hint: () => changed?.(),
    fire: (ms: number) => {
      for (const timer of Array.from(timeouts)) {
        if (timer.ms !== ms) continue;
        timeouts.delete(timer);
        timer.fn();
      }
    },
  };
}

test("the display is unknown until read, then follows it while someone listens", async () => {
  const h = watchHarness(true);
  assert.equal(h.watch.get(), null);
  assert.equal(h.reads.length, 0, "nothing is read while nobody listens");
  const off = h.listen();
  await flush();
  assert.equal(h.watch.get(), true);
  assert.deepEqual(h.seen, [true]);
  assert.deepEqual(h.reads, [MAIN]);
  assert.deepEqual(
    [...h.intervals].map((timer) => timer.ms),
    [DISPLAY_HDR_POLL_MS],
  );

  h.poll();
  await flush();
  assert.deepEqual(h.seen, [true], "an unchanged display notifies nobody");

  h.set(false);
  h.poll();
  await flush();
  assert.deepEqual(h.seen, [true, false]);

  off();
  assert.equal(h.intervals.size, 0);
  assert.equal(h.timeouts.size, 0);
  assert.equal(h.unlistened(), 1);
  assert.equal(h.watch.get(), null, "a later playback reads the display afresh");
});

test("a moved window or mpv's own display report re-reads after a short settle", async () => {
  const h = watchHarness(false);
  h.listen();
  await flush();
  h.set(true);
  h.hint();
  h.hint();
  assert.equal(h.reads.length, 1, "the hint is debounced");
  h.fire(600);
  await flush();
  assert.equal(h.reads.length, 2);
  assert.equal(h.watch.get(), true);
});

test("a read that fails or never answers ends as an SDR display", async () => {
  const failing = watchHarness(Promise.reject(new Error("no display")));
  failing.listen();
  await flush();
  assert.equal(failing.watch.get(), false);

  const hanging = watchHarness(new Promise<boolean>(() => {}));
  hanging.listen();
  await flush();
  assert.equal(hanging.watch.get(), null);
  hanging.fire(DISPLAY_HDR_FIRST_READ_MS);
  assert.equal(hanging.watch.get(), false);
  assert.deepEqual(hanging.seen, [false]);
});

test("a new target keeps the last answer until its own read lands", async () => {
  const h = watchHarness(true);
  h.listen();
  await flush();
  const other: DisplayHdrTarget = {
    embed: false,
    monitor: {
      id: "m2",
      deviceName: "\\\\.\\DISPLAY2",
      deviceId: "",
      name: "Second",
      isPrimary: false,
      x: 1920,
      y: 0,
      width: 1920,
      height: 1080,
      scaleFactor: 1,
    },
  };
  h.set(false);
  h.watch.setTarget(other);
  assert.equal(h.watch.get(), true, "playback is not sent back to unknown");
  await flush();
  assert.equal(h.watch.get(), false);
  assert.deepEqual(h.reads.at(-1), other);
  const count = h.reads.length;
  h.watch.setTarget({ ...other });
  await flush();
  assert.equal(h.reads.length, count, "the same target is not read again");
});

test("a slow read never replaces the answer of a later one", async () => {
  const answers: Array<(value: boolean) => void> = [];
  const h = watchHarness(false);
  h.listen();
  await flush();
  h.set(new Promise<boolean>((resolve) => answers.push(resolve)));
  h.poll();
  await flush();
  h.set(new Promise<boolean>((resolve) => answers.push(resolve)));
  h.poll();
  await flush();
  assert.equal(answers.length, 2);
  answers[1](true);
  await flush();
  assert.equal(h.watch.get(), true);
  answers[0](false);
  await flush();
  assert.equal(h.watch.get(), true, "the older read came back last");
  assert.deepEqual(h.seen, [false, true]);
});

test("an answer for a stopped watch is dropped", async () => {
  let release: (value: boolean) => void = () => {};
  const h = watchHarness(new Promise<boolean>((resolve) => (release = resolve)));
  const off = h.listen();
  await flush();
  off();
  release(true);
  await flush();
  assert.equal(h.watch.get(), null);
  assert.deepEqual(h.seen, []);
});

test("the player reads settings through the HDR scope and the toggle leaves Automatic", () => {
  const player = read("src/views/player.tsx");
  assert.match(player, /<HdrAutoScope>\s*<NativePlayerView src=\{src\} \/>\s*<\/HdrAutoScope>/);
  const scope = read("src/views/player/hdr-auto-scope.tsx");
  assert.match(scope, /autoHdrToSdr\(live, told\.current, lineFreeStart\.current\)/);
  assert.match(scope, /<SettingsScope settings=\{effective\}>/);
  const toggle = read("src/components/player/transport/hdr-toggle-btn.tsx");
  assert.match(toggle, /update\(\{ playerHdrToSdr: !on, playerHdrAuto: false \}\)/);
});

test("the display read follows the session's monitor, as mpv_start does", () => {
  const mpvRs = read("src-tauri/src/mpv.rs");
  assert.match(mpvRs, /fn session_target_monitor\(/);
  assert.match(
    mpvRs,
    /let target_monitor =\s*session_target_monitor\(&app, want_embed, args\.separate_display\.as_ref\(\)\);/,
  );
  assert.match(
    mpvRs,
    /pub async fn display_hdr_active\(\s*_app: AppHandle,\s*embed: Option<bool>,\s*separate_display: Option<crate::monitors::MonitorInfo>,\s*\)/,
  );
  // Callers that pass nothing keep reading Harbor's own window, as before.
  assert.match(mpvRs, /session_target_monitor\(&_app, embed\.unwrap_or\(true\), /);
});

test("settings offer Automatic between tone mapping and the true HDR choices, and search finds it", () => {
  const picker = read("src/views/settings/player-panel/hdr-mode.tsx");
  const order = ['id: "sdr"', 'id: "auto"', 'id: "hdrWindow"', 'id: "hdrEmbedded"'].map((id) =>
    picker.indexOf(id),
  );
  assert.ok(order.every((at) => at >= 0));
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
  assert.match(picker, /update\(HDR_MODE_FLAGS\[o\.id\]\)/);
  assert.match(read("src/views/settings/nav.tsx"), /label: "Automatic, match the display"/);
});

test("every language says the Automatic choice and names the settings it speaks of as their rows do", async () => {
  const picker = read("src/views/settings/player-panel/hdr-mode.tsx");
  const { LANGUAGES } = await import("../src/lib/i18n/languages.ts");
  for (const { code } of LANGUAGES) {
    if (code === "en") continue;
    const said = (await import(`../src/lib/i18n/locales/${code}/hdr-auto.ts`)).default as Record<
      string,
      string
    >;
    const catalog = (await import(`../src/lib/i18n/locales/${code}.ts`)).default as Record<
      string,
      string
    >;
    const [label, sub] = Object.keys(said);
    assert.equal(Object.keys(said).length, 2, code);
    assert.equal(label, "Automatic, match the display");
    assert.ok(
      picker.includes(`t("${label}")`) && picker.includes(`'${sub}'`),
      "texts of the picker",
    );
    for (const [key, value] of Object.entries(said)) {
      assert.ok(value.trim() && value !== key, `${code}: ${key} is not translated`);
      assert.equal(catalog[key], value, `${code}: ${key} is written over`);
    }
    for (const choice of ["True HDR, embedded", "Tonemap to SDR", "Line-free video mode"]) {
      assert.ok(sub.includes(choice), `the English text names ${choice}`);
      assert.ok(said[sub].includes(catalog[choice]), `${code}: does not name ${choice}`);
    }
  }
});
