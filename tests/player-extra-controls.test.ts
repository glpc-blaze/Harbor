import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import {
  DEFAULT_DEFAULT_CONFIG,
  DEFAULT_STREMIO_CONFIG,
  CONTROL_META,
} from "../src/lib/player-chrome.ts";
import { sanitizeClipLength } from "../src/lib/seek-step.ts";
import * as hotkeys from "../src/lib/hotkeys.ts";
import * as jumpMarks from "../src/lib/player/jump-marks.ts";

function loadExtras() {
  const compiled = ts.transpileModule(
    readFileSync("src/components/player/transport/extra-controls.tsx", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const icon = (name: string) => () => React.createElement("svg", { "data-icon": name });
  const mocks: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "lucide-react": new Proxy({}, { get: (_t, name) => icon(String(name)) }),
    "@/lib/i18n": {
      useT: () => (key: string, vars?: Record<string, string>) =>
        key.replace(/\{(\w+)\}/g, (_m, name) => vars?.[name] ?? ""),
    },
    "@/lib/hotkeys": hotkeys,
    "@/lib/player/overlay-dismiss": { watchOutsideMouseDown: () => () => {} },
    "@/lib/settings": { useSettings: () => ({ settings: { hotkeys: {} } }) },
    "./transport-utils": { fmtTime: (s: number) => `${s}s` },
    "@/lib/player/jump-marks": jumpMarks,
    "@/lib/trickplay": { thumbCacheGet: () => undefined, subscribeThumbnails: () => () => {} },
    "./hotkey-label": { withHotkey: (label: string, id: string) => `${label} [${id}]` },
    "./tooltip": {
      Tooltip: ({ label, children }: any) =>
        typeof label === "string"
          ? React.createElement("span", { "data-tip": label }, children)
          : React.createElement("span", null, React.createElement("i", null, label), children),
    },
  };
  const exports = {} as typeof import("../src/components/player/transport/extra-controls");
  new Function("require", "exports", compiled)((name: string) => {
    assert.ok(name in mocks, `unexpected import ${name}`);
    return mocks[name];
  }, exports);
  return exports;
}

const Button = ({ onClick, ariaLabel, disabled, active, children }: any) =>
  React.createElement(
    "button",
    {
      "aria-label": ariaLabel,
      disabled,
      "data-wired": onClick ? "yes" : "no",
      "data-active": active ? "yes" : "no",
    },
    children,
  );

test("the recovery buttons call their actions and show their hotkeys", () => {
  const { ExtraControl } = loadExtras();
  const html = (id: "reload-source" | "restart-server", extras: object) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, { id, ctx: { extras, Button, iconSize: 22 } }),
    );
  const reload = html("reload-source", { onReloadSource: () => {} });
  assert.match(reload, /aria-label="Reload source"/);
  assert.match(reload, /data-tip="Reload source \[playerReloadSource\]"/);
  assert.match(reload, /data-wired="yes"/);
  const restart = html("restart-server", { onRestartServer: () => {} });
  assert.match(restart, /data-tip="Restart streaming server \[playerRestartServer\]"/);
});

test("a button whose action is unavailable is not shown, except in the layout editor", () => {
  const { ExtraControl } = loadExtras();
  const render = (editing: boolean) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "restart-server",
        ctx: { extras: {}, editing, Button, iconSize: 22 },
      }),
    );
  assert.equal(render(false), "");
  assert.match(render(true), /disabled=""/);
});

test("lock and previous channel call their actions and only show when they can run", () => {
  const { ExtraControl } = loadExtras();
  const render = (id: "screen-lock" | "prev-channel", extras: object, editing = false) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, { id, ctx: { extras, editing, Button, iconSize: 22 } }),
    );
  assert.match(
    render("screen-lock", { screenLock: () => {} }),
    /data-tip="Lock player controls \[playerScreenLock\]"/,
  );
  assert.match(
    render("prev-channel", { onPrevChannel: () => {} }),
    /data-tip="Previous channel \[playerPrevChannel\]"/,
  );
  assert.equal(render("prev-channel", {}), "", "not on a film or episode");
  assert.equal(render("screen-lock", {}), "", "not while the lock is turned off");
  assert.match(render("prev-channel", {}, true), /disabled=""/);
});

test("the GIF button follows the recorder's state and the clip button opens the chooser", () => {
  const { ExtraControl } = loadExtras();
  const gif = (state: string) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "gif-record",
        ctx: { extras: { gif: { state, toggle: () => {} } }, Button, iconSize: 22 },
      }),
    );
  assert.match(gif("idle"), /data-tip="Record GIF \[playerGifRecord\]"/);
  assert.match(gif("recording"), /aria-label="Stop GIF recording"/);
  assert.match(gif("encoding"), /disabled=""/, "no second press while the GIF saves");
  const clip = renderToStaticMarkup(
    React.createElement(ExtraControl, {
      id: "clip-record",
      ctx: { extras: { onClip: () => {} }, Button, iconSize: 22 },
    }),
  );
  assert.match(clip, /data-tip="Save video clip \[playerClipRecord\]"/);
});

test("the jump buttons seek to the start, the end and the 0-9 grid, and stay off live", () => {
  const { ExtraControl } = loadExtras();
  const seeks: number[] = [];
  const jump = { to: (sec: number) => seeks.push(sec), durationSec: 600 };
  const render = (id: "jump-start" | "jump-end" | "jump-digits", extras: object) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, { id, ctx: { extras, Button, iconSize: 22 } }),
    );
  assert.match(render("jump-start", { jump }), /data-tip="Jump to start \[playerStart\]"/);
  assert.match(render("jump-end", { jump }), /data-tip="Jump to end \[playerEnd\]"/);
  assert.match(render("jump-digits", { jump }), /aria-label="Jump through video 0-9"/);
  assert.match(render("jump-digits", { jump }), /data-wired="yes"/);
  assert.match(
    render("jump-digits", { jump: { ...jump, durationSec: 0 } }),
    /data-wired="no"/,
    "no grid before the duration is known",
  );
  for (const id of ["jump-start", "jump-end", "jump-digits"] as const) {
    assert.equal(render(id, {}), "", `${id} is not shown on a live channel`);
  }
  assert.deepEqual(jumpMarks.jumpTargets(600), [0, 60, 120, 180, 240, 300, 360, 420, 480, 540]);
});

test("jump marks pin, flash and only notify on a change", async () => {
  let calls = 0;
  const off = jumpMarks.subscribeJumpMarks(() => calls++);
  jumpMarks.setJumpMarksPinned(true);
  jumpMarks.setJumpMarksPinned(true);
  assert.equal(calls, 1);
  assert.equal(jumpMarks.jumpMarksVisible(), true);
  jumpMarks.setJumpMarksPinned(false);
  jumpMarks.flashJumpMarks(20);
  assert.equal(jumpMarks.jumpMarksVisible(), true);
  await new Promise<void>((resolve) => {
    const stop = jumpMarks.subscribeJumpMarks(() => {
      if (!jumpMarks.jumpMarksVisible()) {
        stop();
        resolve();
      }
    });
  });
  assert.equal(jumpMarks.jumpMarksVisible(), false);
  off();
});

test("the stats button toggles the overlay and names what a press does", () => {
  const { ExtraControl } = loadExtras();
  const stats = (on: boolean) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "stats",
        ctx: { extras: { stats: { on, toggle() {} } }, Button, iconSize: 22 },
      }),
    );
  assert.match(stats(false), /aria-label="Show stats"/);
  assert.match(stats(true), /aria-label="Hide stats"/);
  assert.match(stats(true), /data-active="yes"/);
  assert.match(stats(false), /data-wired="yes"/);
  const offline = renderToStaticMarkup(
    React.createElement(ExtraControl, { id: "stats", ctx: { extras: {}, Button, iconSize: 22 } }),
  );
  assert.equal(offline, "");
});

test("the A-B loop button names the loop's state and opens a menu with its keys", () => {
  const { ExtraControl } = loadExtras();
  const loop = (a: number | null, b: number | null) =>
    renderToStaticMarkup(
      React.createElement(ExtraControl, {
        id: "ab-loop",
        ctx: {
          extras: { loop: { a, b, setA() {}, setB() {}, clear() {} } },
          Button,
          iconSize: 22,
        },
      }),
    );
  assert.match(loop(null, null), /aria-label="A-B loop"/);
  assert.match(loop(null, null), />Off</);
  assert.match(loop(12, null), /Start set at 12s/);
  assert.match(loop(12, 40), /Looping 12s – 40s/);
  assert.match(loop(12, 40), /data-wired="yes"/);
  const offline = renderToStaticMarkup(
    React.createElement(ExtraControl, { id: "ab-loop", ctx: { extras: {}, Button, iconSize: 22 } }),
  );
  assert.equal(offline, "", "not shown to a Together guest or a live channel");
});

test("clip length keeps whole seconds inside mpv's reach and defaults to 30", () => {
  assert.equal(sanitizeClipLength(45, 30), 45);
  assert.equal(sanitizeClipLength(12.6, 30), 13);
  assert.equal(sanitizeClipLength(2, 30), 30);
  assert.equal(sanitizeClipLength(600, 30), 30);
  assert.equal(sanitizeClipLength("60", 30), 30);
  const recorder = readFileSync("src/views/player/hooks/use-clip-recorder.ts", "utf8");
  assert.match(recorder, /beforeSec: seconds/);
  assert.match(readFileSync("src/lib/settings/defaults.ts", "utf8"), /clipLengthSec: 30,/);
});

test("the new buttons ship hidden in both layouts so no bar changes on update", () => {
  for (const config of [DEFAULT_DEFAULT_CONFIG, DEFAULT_STREMIO_CONFIG]) {
    for (const id of [
      "reload-source",
      "restart-server",
      "screen-lock",
      "prev-channel",
      "gif-record",
      "clip-record",
      "ab-loop",
      "stats",
      "jump-start",
      "jump-end",
      "jump-digits",
    ] as const) {
      const entry = config.controls.find((c) => c.id === id);
      assert.ok(entry, id);
      assert.equal(entry.hidden, true, id);
    }
  }
  assert.equal(CONTROL_META["reload-source"].label, "Reload source");
});
