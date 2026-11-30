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
    "@/lib/i18n": { useT: () => (key: string) => key },
    "./hotkey-label": { withHotkey: (label: string, id: string) => `${label} [${id}]` },
    "./tooltip": {
      Tooltip: ({ label, children }: any) =>
        React.createElement("span", { "data-tip": label }, children),
    },
  };
  const exports = {} as typeof import("../src/components/player/transport/extra-controls");
  new Function("require", "exports", compiled)((name: string) => {
    assert.ok(name in mocks, `unexpected import ${name}`);
    return mocks[name];
  }, exports);
  return exports;
}

const Button = ({ onClick, ariaLabel, disabled, children }: any) =>
  React.createElement(
    "button",
    { "aria-label": ariaLabel, disabled, "data-wired": onClick ? "yes" : "no" },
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

test("the new buttons ship hidden in both layouts so no bar changes on update", () => {
  for (const config of [DEFAULT_DEFAULT_CONFIG, DEFAULT_STREMIO_CONFIG]) {
    for (const id of ["reload-source", "restart-server", "screen-lock", "prev-channel"] as const) {
      const entry = config.controls.find((c) => c.id === id);
      assert.ok(entry, id);
      assert.equal(entry.hidden, true, id);
    }
  }
  assert.equal(CONTROL_META["reload-source"].label, "Reload source");
});
