import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(path, mocks = {}) {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  );
  const module = { exports: {} };
  new Function("require", "module", "exports", "window", outputText)(
    (name) => {
      assert.ok(Object.hasOwn(mocks, name), name);
      return mocks[name];
    },
    module,
    module.exports,
    globalThis,
  );
  return module.exports;
}
const { rankMangaSearch, mangaSearchScore } = load("src/lib/manga/search-relevance.ts");
test("exact and alternate titles rank ahead of sequels, stable within ties", () => {
  const items = [
    { id: "sequel", title: "Solo Leveling: Ragnarok" },
    { id: "exact", title: "Solo Leveling" },
    { id: "alias", title: "Ore dake Level Up na Ken", altTitle: "Solo Leveling" },
    { id: "other", title: "Different work" },
  ];
  assert.deepEqual(
    rankMangaSearch(items, "solo leveling").map((m) => m.id),
    ["exact", "alias", "sequel", "other"],
  );
  assert.equal(mangaSearchScore(items[1], "solo levelng") > 0, true);
  assert.equal(mangaSearchScore({ title: "進撃の巨人" }, "進撃の巨人"), 100);
  assert.equal(mangaSearchScore({ title: "Pokémon" }, "pokemon"), 100);
});
function apiHarness(providers) {
  const zero = () => 0;
  return load("src/lib/manga/api.ts", {
    "./portable-title": {},
    "@/lib/storage-recovery": {},
    "./sources": {
      activeMangaSourceId: () => "all",
      ensureMangaSources: async () => {},
      aggregateSubProviders: () => providers,
    },
    "./sources/aggregate": {},
    "./sources/suwayomi/source-events": { suwayomiSourcesRevision: zero },
    "./sources/suwayomi/source-order": { suwayomiSourceOrderRevision: zero },
    "./library-events": { mangaLibraryRevision: zero },
    "./lang-filter": { mangaLangFilterRevision: zero },
    "./model": {},
  });
}
test("combined browse streams extension results, coalesces requests and replays cached results", async () => {
  let runs = 0,
    release;
  const preferred = {
    id: "preferred",
    browseSearch: async (q, offset, emit) => {
      runs++;
      emit([{ id: "e1~1", title: q }]);
      await new Promise((r) => (release = r));
      return [
        { id: "e1~1", title: q },
        { id: "e2~2", title: q },
      ];
    },
  };
  const failed = {
    id: "failed",
    search: async () => {
      throw Error("unavailable");
    },
  };
  const api = apiHarness([preferred, failed]);
  const first = [],
    second = [];
  const a = api.searchMangaStream("Solo Leveling", 0, undefined, (c) => first.push(...c));
  await new Promise((r) => setTimeout(r, 0));
  const b = api.searchMangaStream("Solo Leveling", 0, undefined, (c) => second.push(...c));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(runs, 1);
  assert.equal(first.length, 1);
  assert.equal(second.length, 1);
  release();
  const [x, y] = await Promise.all([a, b]);
  assert.deepEqual(x, y);
  assert.deepEqual(
    first.map((i) => i.id),
    ["preferred::e1~1", "preferred::e2~2"],
  );
  assert.deepEqual(first, second);
});
test("obsolete search stops publishing and cancels queued extension work", async () => {
  let release,
    cancelled = false;
  const api = apiHarness([
    {
      id: "source",
      browseSearch: async (q, o, emit, isCancelled) => {
        await new Promise((r) => (release = r));
        cancelled = isCancelled();
        emit([{ id: "1", title: q }]);
        return [];
      },
    },
  ]);
  const controller = new AbortController(),
    chunks = [];
  const p = api.searchMangaStream("old", 0, undefined, (c) => chunks.push(...c), controller.signal);
  await new Promise((r) => setTimeout(r, 0));
  controller.abort();
  release();
  await p;
  assert.equal(cancelled, true);
  assert.deepEqual(chunks, []);
});
test("complete empty search is cached, failed searches are not", async () => {
  let runs = 0;
  const api = apiHarness([
    {
      id: "source",
      search: async () => {
        runs++;
        return [];
      },
    },
  ]);
  await api.searchMangaStream("missing", 0, undefined, () => {});
  await api.searchMangaStream("missing", 0, undefined, () => {});
  assert.equal(runs, 1);
  let failures = 0;
  const bad = apiHarness([
    {
      id: "broken",
      search: async () => {
        failures++;
        throw Error("unavailable");
      },
    },
  ]);
  for (let i = 0; i < 2; i++)
    await assert.rejects(
      bad.searchMangaStream("missing", 0, undefined, () => {}),
      /All manga sources failed/,
    );
  assert.equal(failures, 2);
});
