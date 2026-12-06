import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(file: string, deps: Record<string, unknown>) {
  const source = readFileSync(new URL("../" + file, import.meta.url), "utf8").replace(
    "import.meta.env.DEV",
    "false",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name: string) => {
      assert.ok(name in deps, name);
      return deps[name];
    },
    mod,
    mod.exports,
  );
  return mod.exports as any;
}

test("large history migration preserves all titles and marks, and updates only one bucket", () => {
  const values = new Map<string, string>();
  const writes: string[] = [];
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => values.delete(key),
    },
  });
  const put = (key: string, value: string) => {
    writes.push(key);
    values.set(key, value);
    return true;
  };
  try {
    const p = load("src/lib/manga-progress.ts", {
      react: {},
      "./profiles": {},
      "./storage-recovery": { persistCritical: put, setItemWithRecovery: put },
      "./durable-store": { syncDurableStore() {} },
      "./manga/sources/suwayomi/progress-bridge": { queueSuwayomiProgress() {} },
    });
    const key = "harbor.mangaread.v1.fixture";
    const readKey = "harbor.mangaread.chapters.v1.fixture";
    const titles = Array.from({ length: 600 }, (_, i) => ({
      id: `m${i}`,
      title: "Long title ".repeat(10),
      chapterId: "c1",
      chapterNumber: "1",
      chapterLabel: "1",
      page: 3,
      totalPages: 10,
      updatedAt: i,
    }));
    values.set(key, JSON.stringify(titles));
    const read = Object.fromEntries(
      titles.map((e) => [e.id, Array.from({ length: 20 }, (_, i) => `chapter-${i}`)]),
    );
    values.set(readKey, JSON.stringify(read));
    p.recordMangaProgress("fixture", { ...titles[0], page: 9, updatedAt: 999 });
    p.recordMangaChapterRead("fixture", "m0", "new");
    assert.equal(values.get(key), '{"sharded":1}');
    assert.equal(values.get(readKey), '{"sharded":1}');
    assert.equal(p.listMangaProgress("fixture").length, 600);
    assert.equal(p.listMangaProgress("fixture")[0].page, 9);
    assert.equal(p.listReadMangaChapters("fixture", "m599").length, 20);
    writes.length = 0;
    p.recordMangaProgress("fixture", { ...titles[3], page: 8, updatedAt: 1000 });
    p.recordMangaChapterRead("fixture", "m0", "another");
    assert.equal(writes.length, 2);
    assert.ok(writes.every((k) => k.includes(".bucket.")));
    p.removeMangaChapterRead("fixture", "m0", "new");
    assert.equal(p.listReadMangaChapters("fixture", "m0").includes("new"), false);
    p.removeMangaProgressEntry("fixture", "m3");
    assert.equal(p.listMangaProgress("fixture").length, 599);
    p.removeMangaProgress("fixture");
    assert.equal(p.listMangaProgress("fixture").length, 0);
    assert.equal(
      [...values.keys()].some((k) => k.startsWith(key)),
      false,
    );
  } finally {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("remote bookmark persistence consults live privacy before the snapshot updates", async () => {
  const calls: string[] = [];
  let privacy = false;
  const devices = load("src/lib/remote/manga-devices.ts", {});
  const m = load("src/lib/remote/manga-session.ts", {
    "@/lib/manga-bookmarks": {
      listMangaBookmarks: () => [{ mangaId: "M", id: "bm" }],
      addMangaBookmark: () => calls.push("add"),
      removeMangaBookmark: () => calls.push("remove"),
    },
    "./manga-devices": devices,
  });
  m.registerRemoteManga({
    mangaId: "M",
    chapterId: "C",
    pid: "p",
    pageCount: 4,
    exitLocalReader: 0,
    display: { privateReading: false },
    isPrivate: () => privacy,
    bookmarkCurrent: () => ({}),
    jumpBookmark: () => calls.push("jump"),
  });
  const scope = m.buildRemoteMangaState().scope;
  privacy = true;
  assert.deepEqual(m.buildRemoteMangaState().bookmarks, []);
  await m.dispatchMangaCommand({ action: "mangaBookmark", scope, page: 1 });
  await m.dispatchMangaCommand({ action: "mangaJumpBookmark", scope, id: "bm" });
  await m.dispatchMangaCommand({ action: "mangaBookmarkRemove", scope, id: "bm" });
  assert.deepEqual(calls, []);
  privacy = false;
  await m.dispatchMangaCommand({ action: "mangaBookmark", scope, page: 1 });
  assert.deepEqual(calls, ["add"]);
});

test("a transient HTTP failure does not poison image origin routing", async () => {
  const prior = { window: globalThis.window, fetch: globalThis.fetch };
  Object.assign(globalThis, { window: { __TAURI_INTERNALS__: {} } });
  let browserCalls = 0;
  let nativeCalls = 0;
  const image = new Blob(["image"], { type: "image/png" });
  globalThis.fetch = (async () => {
    browserCalls++;
    return browserCalls === 1 ? new Response("unavailable", { status: 503 }) : new Response(image);
  }) as typeof fetch;
  try {
    const upscale = load("src/views/manga/manga-reader/manga-upscale.ts", {
      "@/lib/manga/upscale": {},
      "@/lib/manga/upscale/eligibility": {},
      "@/lib/manga/upscale/best": {},
      "./chapter-image-cache": { cachedChapterImage: () => null },
      "./reader-utils": {
        fetchImageObjectUrl: async () => {
          nativeCalls++;
          throw Error("unavailable");
        },
        IMAGE_FALLBACK_HEADERS: {},
      },
    });
    assert.equal(await upscale.readBlob("https://fixture.invalid/page.png"), null);
    assert.equal((await upscale.readBlob("https://fixture.invalid/page.png")).type, "image/png");
    assert.equal(browserCalls, 2);
    assert.equal(nativeCalls, 1);
  } finally {
    Object.assign(globalThis, prior);
  }
});
