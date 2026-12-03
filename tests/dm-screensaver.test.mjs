import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";
function load(file, deps) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8").replaceAll(
    "import.meta.env.DEV",
    "false",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, api);
  return api;
}
function setup() {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  window.matchMedia = () => ({ matches: false });
  return { dom, root: createRoot(document.getElementById("root")) };
}
test("idle screensaver hides the DM dialog, disables thread reads and retains the mounted draft", async () => {
  const f = setup();
  const state = load("../src/lib/screensaver/state.ts", { react: React });
  let open;
  let mounts = 0;
  const noop = () => () => {};
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "react-dom": ReactDOM,
    "lucide-react": {
      Minus: () => null,
      SquarePen: () => null,
      Settings2: () => null,
      X: () => null,
    },
    "@/lib/social/dm-presence": { startDmPresence: noop },
    "@/lib/screensaver/state": state,
    "@/components/dm/dm-unread-badge": { DmUnreadBadge: () => null },
    "@/assets/harbor-logo-test.svg": { default: "" },
    "@/lib/i18n": { useT: () => (text) => text },
    "@/lib/theme-auth": { subscribeAuthor: noop },
    "@/lib/social/dm-store": {
      useDmState: () => ({ authed: true, conversations: [] }),
      startDmPolling: noop,
      refreshDm: async () => {},
      subscribeDmIncoming: noop,
      subscribeDmToastPreview: noop,
      subscribeOpenDm: (fn) => {
        open = fn;
        return () => {};
      },
    },
    "@/lib/social/dm-preferences": {
      hydrateDmPrefsFromServer: async () => {},
      currentDmSoundEnabled: () => false,
      currentDmToastEnabled: () => false,
    },
    "@/lib/social/presence": { currentStatus: () => "online" },
    "@/lib/social/dm-chime": {},
    "@/lib/social/dm-format": {},
    "./dm-avatar": {},
    "./dm-inbox": { DmInbox: () => null },
    "./dm-new-message": {},
    "./dm-thread": {
      DmThread: ({ visible }) => {
        const [draft] = React.useState("An unsent draft 😭");
        React.useEffect(() => {
          mounts++;
        }, []);
        return React.createElement("input", {
          value: draft,
          readOnly: true,
          "data-thread-visible": String(visible),
        });
      },
    },
    "./dm-settings": {},
    "@/lib/social/dm-appearance": { useDmAppearance: () => ({ width: 420, height: 560 }) },
  };
  const { DmLauncher } = load("../src/components/dm/dm-launcher.tsx", deps);
  try {
    await React.act(() => f.root.render(React.createElement(DmLauncher)));
    await React.act(() => open("thread"));
    assert.equal(document.querySelector("input").getAttribute("data-thread-visible"), "true");
    await React.act(() => state.setScreensaverActive(true));
    assert.equal(document.querySelector('[role="dialog"]').style.display, "none");
    assert.equal(document.querySelector("input").getAttribute("data-thread-visible"), "false");
    assert.ok(document.querySelector('[role="dialog"]').hasAttribute("inert"));
    await React.act(() =>
      window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" })),
    );
    assert.ok(
      document.querySelector('[role="dialog"]'),
      "dismissing idle must not close the hidden composer",
    );
    await React.act(() => state.setScreensaverActive(false));
    assert.equal(document.querySelector("input").value, "An unsent draft 😭");
    assert.equal(mounts, 1);
  } finally {
    await React.act(() => f.root.unmount());
    f.dom.window.close();
  }
});
test("the actual screensaver publishes its visible lifetime and clears it after dismissal", async () => {
  const f = setup();
  const state = load("../src/lib/screensaver/state.ts", { react: React });
  let idle = true;
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/screensaver/state": state,
    "@/lib/big-picture": { useBigPicture: () => ({ active: false }) },
    "@/lib/settings": {
      useSettings: () => ({
        settings: { screensaver: true, screensaverStyle: "catBoat", screensaverDelayMin: 1 },
      }),
    },
    "@/lib/view": { useView: () => ({ player: null, picker: null, topKind: "home" }) },
    "@/lib/player/playback-clock": { usePlaybackStatus: () => "stopped" },
    "@/lib/screensaver/use-idle-screensaver": {
      useIdleScreensaver: () => ({ active: idle, dismiss: () => {} }),
    },
    "@/lib/screensaver/media": { onScreensaverPreview: () => () => {} },
    "./cat-boat-overlay": { CatBoatOverlay: () => null },
  };
  const { ScreensaverRoot } = load("../src/components/screensaver/screensaver-root.tsx", deps);
  try {
    await React.act(async () => f.root.render(React.createElement(ScreensaverRoot)));
    assert.equal(state.screensaverActive(), true);
    idle = false;
    await React.act(() => f.root.render(React.createElement(ScreensaverRoot)));
    await React.act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    assert.equal(state.screensaverActive(), false);
  } finally {
    await React.act(() => f.root.unmount());
    assert.equal(state.screensaverActive(), false);
    f.dom.window.close();
  }
});
