import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";

function load(file, resolve) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8")
    .replaceAll("import.meta.env.DEV", "false")
    .replaceAll("import.meta.env", "({})");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const api = {};
  new Function("require", "exports", output)(resolve, api);
  return api;
}

// Everything the two real components draw with is replaced by a part that draws nothing, apart
// from the three below that say which page is on screen.
const blank = new Proxy(
  {},
  {
    get: (_, name) => (name === "__esModule" ? false : () => undefined),
  },
);
const mark = (name, props = {}) => React.createElement("div", { "data-page": name, ...props });

function mountThemePage() {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const noop = () => () => {};
  const settings = { settings: { theme: { preset: "cool-grey" } }, update: () => {} };
  const shared = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/i18n": { useT: () => (text) => text },
    "@/lib/settings": { useSettings: () => settings },
    "@/lib/custom-themes": { getCustomThemes: () => [], subscribeCustomThemes: noop },
    "@/lib/theme": {
      FEATURED_CUSTOM_THEMES: [],
      TEMPLATE_THEMES: [],
      THEME_PRESETS: {},
      getThemeById: () => null,
    },
    "@/lib/theme-js-consent": { subscribeThemeJsConsent: noop },
    "@/lib/discord/activity-hint": { pushActivityHint: noop },
  };
  const store = load("../src/views/settings/theme-panel/library-open-store.ts", (name) => {
    assert.equal(name, "react");
    return React;
  });
  const section = load("../src/views/settings/theme-panel/custom-themes-section.tsx", (name) => {
    if (name === "./library-open-store") return store;
    if (name === "./custom-themes-section/hero-cards") {
      return {
        HeroCards: ({ onOpenLibrary }) =>
          React.createElement("button", { "data-page": "your-themes", onClick: onOpenLibrary }),
      };
    }
    if (name === "./custom-themes-section/library-browser") {
      return {
        LibraryBrowser: ({ initialTab }) => mark("theme-library", { "data-tab": initialTab }),
      };
    }
    return shared[name] ?? blank;
  });
  const subTabs = load("../src/views/settings/sub-tabs.tsx", (name) =>
    name === "./tab-registry" ? { SECTION_TABS: {} } : shared[name],
  );
  const { applySettingsTabRequest } = load(
    "../src/views/settings/anchor-navigation.ts",
    () => React,
  );
  const { ThemePanel } = load("../src/views/settings/theme-panel.tsx", (name) => {
    if (name === "./theme-panel/library-open-store") return store;
    if (name === "./theme-panel/custom-themes-section") return section;
    if (name === "./sub-tabs") return subTabs;
    if (name === "./theme-panel/color-theme-body") return { ColorThemeBody: () => mark("theme") };
    if (name === "./shared") {
      return { ROW_DESC: "", Section: ({ children }) => children, Segmented: () => null };
    }
    return shared[name] ?? blank;
  });

  // The settings page keeps what a panel registered only while it lists tabs, and hands a click
  // on a sidebar tab to it. Both lines are the ones in src/views/settings.tsx.
  let registered = null;
  const live = () => (registered?.tabs.length > 0 ? registered : null);
  const root = createRoot(document.getElementById("root"));
  const page = () => document.querySelector("[data-page]")?.getAttribute("data-page");
  return {
    page,
    highlighted: () => live()?.value ?? null,
    async show() {
      await React.act(() =>
        root.render(
          React.createElement(
            subTabs.SubTabsProvider,
            { value: { section: "theme", reg: null, setReg: (reg) => (registered = reg) } },
            React.createElement(ThemePanel),
          ),
        ),
      );
    },
    async clickSidebar(tab) {
      await React.act(() => {
        applySettingsTabRequest(live(), { section: "theme", tab });
      });
    },
    async openLibraryFromYourThemes() {
      await React.act(() => document.querySelector("button[data-page='your-themes']").click());
    },
    async close() {
      await React.act(() => root.unmount());
      dom.window.close();
    },
  };
}

test("the sidebar's tabs still switch pages while the Theme Library is open", async () => {
  const f = mountThemePage();
  try {
    await f.show();
    assert.equal(f.page(), "theme");
    await f.clickSidebar("library");
    assert.equal(f.page(), "your-themes");
    await f.openLibraryFromYourThemes();
    assert.equal(f.page(), "theme-library");

    await f.clickSidebar("theme");

    assert.equal(f.page(), "theme", "a click on Theme must leave the library for the Theme tab");
  } finally {
    await f.close();
  }
});

test("Your themes in the sidebar closes the Theme Library that was opened from it", async () => {
  const f = mountThemePage();
  try {
    await f.show();
    await f.clickSidebar("library");
    await f.openLibraryFromYourThemes();
    assert.equal(f.page(), "theme-library");
    assert.equal(f.highlighted(), "mylibrary", "the sidebar shows the library as the open page");

    await f.clickSidebar("library");

    assert.equal(f.page(), "your-themes");
    assert.equal(f.highlighted(), "library");
  } finally {
    await f.close();
  }
});

test("My library in the sidebar opens the Theme Library and the other tabs leave it", async () => {
  const f = mountThemePage();
  try {
    await f.show();
    await f.clickSidebar("mylibrary");
    assert.equal(f.page(), "theme-library");
    assert.equal(f.highlighted(), "mylibrary");

    await f.clickSidebar("theme");

    assert.equal(f.page(), "theme");
    assert.equal(f.highlighted(), "theme");
  } finally {
    await f.close();
  }
});
