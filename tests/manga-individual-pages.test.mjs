import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

function fixture() {
  const root = "/downloads";
  const folder = root + "/Example_Manga/Individual Pages";
  const entry = (name, isDirectory = false, isSymlink = false) => ({
    name,
    isDirectory,
    isFile: !isDirectory,
    isSymlink,
  });
  const dirs = new Map([
    [root, [entry("Example_Manga", true), entry("Linked_Manga", true, true)]],
    [root + "/Example_Manga", [entry("Individual Pages", true), entry("Chapter 1", true)]],
    [
      folder,
      [
        entry("Chapter 2_Page 10_Best.png"),
        entry("Chapter 2_Page 2.jpg"),
        entry("Chapter 2_Page 2_Fast.png"),
        entry("notes.txt"),
        entry("Chapter 2_Page 3.png", false, true),
        entry("nested", true),
      ],
    ],
  ]);
  const reads = [],
    deleted = [];
  const deps = {
    "@tauri-apps/api/path": { join: async (...args) => args.join("/") },
    "@tauri-apps/api/core": { convertFileSrc: (path) => "asset:" + path },
    "@tauri-apps/plugin-fs": {
      readDir: async (path) => {
        reads.push(path);
        if (!dirs.has(path)) throw Error("missing");
        return dirs.get(path);
      },
      stat: async (path) => ({ isDirectory: dirs.has(path), isSymlink: false }),
      remove: async (path) => {
        deleted.push(path);
        dirs.set(
          folder,
          dirs.get(folder).filter((e) => folder + "/" + e.name !== path),
        );
      },
    },
  };
  const source = readFileSync(
    new URL("../src/lib/manga/individual-pages.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => deps[name], mod, mod.exports);
  return { api: mod.exports, root, folder, reads, deleted, dirs };
}

test("individual pages scan existing exports, recognize quality, skip chapter directories and symlinks", async () => {
  const f = fixture();
  const groups = await f.api.listIndividualPages([f.root, f.root, "/unused"]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "Example Manga");
  assert.deepEqual(
    groups[0].pages.map((p) => [p.chapter, p.page, p.quality]),
    [
      ["2", 2, "original"],
      ["2", 2, "fast"],
      ["2", 10, "best"],
    ],
  );
  assert(!f.reads.includes(f.root + "/Example_Manga/Chapter 1"));
  assert(!f.reads.includes(f.root + "/Linked_Manga"));
  assert.equal(f.api.parseIndividualPageName("../Chapter 2_Page 1.png"), null);
  assert.equal(f.api.parseIndividualPageName("Chapter 2_Page 0.png"), null);
});

test("deleting one saved page does not delete another variant or a chapter", async () => {
  const f = fixture();
  const [g] = await f.api.listIndividualPages([f.root]);
  const page = g.pages[1];
  await assert.rejects(
    f.api.deleteIndividualPage(g, { ...page, path: f.root + "/Chapter 1/page.png" }),
    /Invalid/,
  );
  await f.api.deleteIndividualPage(g, page);
  assert.deepEqual(f.deleted, [page.path]);
  await assert.rejects(f.api.deleteIndividualPage(g, page), /no longer available/);
  assert.equal((await f.api.listIndividualPages([f.root]))[0].pages.length, 2);
});
