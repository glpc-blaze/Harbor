import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as React from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";

test("remote upscaling retries cancelled and transient requests and invalidates capabilities only on server generation change", async () => {
  const dom = new JSDOM("<div id='root'></div>");
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  Object.assign(dom.window, { __TAURI_INTERNALS__: {} });
  const cached = new Set<string>();
  const attempts = new Map<string, number>();
  const released: string[] = [];
  let join: ((authed: boolean) => void) | undefined;
  let generation = 1;
  let authenticated = 0;
  let releaseFirst: (() => void) | undefined;
  let validFirst: (() => boolean) | undefined;
  let published = 0;
  const prefetch = async (
    _url: string,
    _headers: unknown,
    key: string,
    _priority: unknown,
    valid: () => boolean,
  ) => {
    const count = (attempts.get(key) ?? 0) + 1;
    attempts.set(key, count);
    if (key.endsWith(":0") && count === 1) {
      validFirst = valid;
      await new Promise<void>((r) => (releaseFirst = r));
      return;
    }
    if (key.endsWith(":0") && count === 2) return;
    if (valid()) cached.add(key);
  };
  const source = readFileSync(
    new URL("../src/views/manga/manga-reader/use-remote-manga-upscale.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  const deps: Record<string, unknown> = {
    react: React,
    "@tauri-apps/api/core": {
      invoke: async (cmd: string, args: any) => {
        if (cmd === "remote_manga_server_state") return [generation, authenticated];
        if (cmd === "remote_manga_release_pages") {
          released.push(...args.urls);
          return;
        }
        if (cmd === "remote_manga_publish_page") return `/manga-upscaled/${++published}`;
        throw Error(cmd);
      },
    },
    "@tauri-apps/api/event": {
      listen: async (_event: string, cb: (event: any) => void) => {
        join = (authed) => cb({ payload: { action: "join", authed } });
        return () => {};
      },
    },
    "@/lib/manga/upscale/gpu-scheduler": { gpuJobs: { wake() {} } },
    "@/lib/manga/upscale": {
      cachedMangaPage: async (key: string) => (cached.has(key) ? new Blob(["fixture"]) : null),
    },
    "@/lib/manga/upscale/best": { cachedBestPage: async () => null },
    "@/lib/manga/upscale/events": { MANGA_PAGE_CACHED_EVENT: "manga-upscale:page-cached" },
    "./manga-upscale": { prefetchMangaPage: prefetch, prefetchBestMangaPage: prefetch },
  };
  new Function("require", "module", "exports", outputText)(
    (name: string) => {
      assert.ok(name in deps, name);
      return deps[name];
    },
    mod,
    mod.exports,
  );
  const { useRemoteMangaUpscale } = mod.exports as {
    useRemoteMangaUpscale: typeof import("../src/views/manga/manga-reader/use-remote-manga-upscale").useRemoteMangaUpscale;
  };
  const pages = Array.from({ length: 10 }, (_, i) => ({ url: `/page-${i}.png` }));
  let urls: (string | null)[] = [];
  const root = createRoot(dom.window.document.getElementById("root")!);
  function Fixture({ page }: { page: number }) {
    urls = useRemoteMangaUpscale({
      mangaId: "m",
      chapterId: "c",
      pages,
      page,
      enabled: true,
      quality: "fast",
      autoDownload: false,
    });
    return null;
  }
  const render = (page: number) =>
    React.act(async () => root.render(React.createElement(Fixture, { page })));
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 100 && !check(); i++)
      await React.act(async () => {
        await new Promise((r) => setTimeout(r, 40));
      });
    assert.ok(check(), "condition did not settle");
  };
  try {
    await render(0);
    await React.act(async () => {
      join?.(false);
      await new Promise((r) => setTimeout(r, 100));
    });
    assert.equal(attempts.size, 0);
    authenticated = 1;
    await React.act(async () => join?.(true));
    await until(() => !!releaseFirst);
    await render(9);
    assert.equal(validFirst?.(), false);
    await React.act(async () => releaseFirst?.());
    await until(() => !!urls[9]);
    await render(0);
    await until(() => !!urls[0]);
    assert.equal(attempts.get("m:c:0"), 3);
    const before = urls[0]!;
    await React.act(async () => {
      join?.(false);
      join?.(true);
      await new Promise((r) => setTimeout(r, 100));
    });
    assert.equal(urls[0], before);
    assert.ok(!released.includes(before));
    generation++;
    await React.act(async () => join?.(true));
    await until(() => !!urls[0] && urls[0] !== before);
    assert.ok(released.includes(before));
  } finally {
    await React.act(async () => root.unmount());
    Object.assign(globalThis, prior);
    dom.window.close();
  }
});
