// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import ts from "typescript";

type BackupModule = typeof import("../src/lib/backup");

// Execute the real backup module with the native boundaries mocked so the
// restore picker can be exercised without Tauri or real file access.
function loadBackup(overrides: Record<string, unknown>): BackupModule {
  const empty = {};
  const mocks: Record<string, unknown> = {
    "@/lib/download-text": empty,
    "@/lib/profile-sync/backup-payload": { buildSyncBackup: () => ({}) },
    "@/lib/theme-storage": empty,
    "@/lib/profiles": { readAllProfilesIdentity: () => [] },
    "@/lib/active-profile-id": { activeProfileId: () => "local" },
    "@/lib/secret-store": empty,
    "@/lib/storage-recovery": empty,
    "@/lib/durable-store": { flushDurableStore: async () => {} },
    "@/lib/settings/backup-restore": {
      isSettingsBackupBlob: () => false,
      restoreSettingsBackup: async () => {},
    },
    "@/lib/local-library": empty,
    "@/lib/settings/secret-fields": { isSettingsSecretsKey: () => false },
    "@/lib/iptv/url-credentials": { URL_SECRET_PLACEHOLDER: "***", hasUrlSecrets: () => false },
    ...overrides,
  };
  const source = readFileSync(new URL("../src/lib/backup.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name: string) => {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected native boundary: ${name}`);
      return mocks[name];
    },
    module,
    module.exports,
  );
  return module.exports as BackupModule;
}

test("restore picks through the native dialog with an extension filter", async () => {
  const opened: unknown[] = [];
  const read: string[] = [];
  const picked = "/home/player/Downloads/Harbor Backup/harbor-backup-2026-10-13.harbx";
  const backup = loadBackup({
    "@tauri-apps/plugin-dialog": {
      open: async (options: unknown) => {
        opened.push(options);
        return picked;
      },
    },
    "@tauri-apps/plugin-fs": {
      readTextFile: async (path: string) => {
        read.push(path);
        return '{"format":"harbor-backup"}';
      },
    },
  });

  assert.equal(await backup.pickBackupFile(), '{"format":"harbor-backup"}');
  assert.deepEqual(opened, [
    {
      multiple: false,
      directory: false,
      filters: [{ name: "Harbor backup", extensions: ["harbx", "json"] }],
    },
  ]);
  assert.deepEqual(read, [picked]);
});

test("cancelling the native picker reads nothing", async () => {
  let reads = 0;
  const backup = loadBackup({
    "@tauri-apps/plugin-dialog": { open: async () => null },
    "@tauri-apps/plugin-fs": {
      readTextFile: async () => {
        reads++;
        return "";
      },
    },
  });

  assert.equal(await backup.pickBackupFile(), null);
  assert.equal(reads, 0);
});

test("a file that cannot be read surfaces the failure", async () => {
  const backup = loadBackup({
    "@tauri-apps/plugin-dialog": { open: async () => "/missing.harbx" },
    "@tauri-apps/plugin-fs": {
      readTextFile: async () => {
        throw new Error("ENOENT");
      },
    },
  });

  await assert.rejects(() => backup.pickBackupFile(), /ENOENT/);
});

function historyFixture(failKey?: string) {
  const storage = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      get length() {
        return storage.size;
      },
      key: (i: number) => [...storage.keys()][i] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  const backup = loadBackup({
    "@/lib/active-profile-id": { activeProfileId: () => "p_target_test" },
    "@/lib/secret-store": {
      getAllSecrets: () => ({}),
      isSecretKey: () => false,
      flushSecrets: async () => {},
    },
    "@/lib/storage-recovery": {
      setItemWithRecovery: (key: string, value: string) => {
        if (key === failKey) return false;
        storage.set(key, value);
        return true;
      },
    },
  });
  return {
    storage,
    backup,
    cleanup: () => {
      if (previous) Object.defineProperty(globalThis, "localStorage", previous);
      else Reflect.deleteProperty(globalThis, "localStorage");
    },
  };
}

function partitionedHistory(profile: string): Record<string, string> {
  const progress = `harbor.mangaread.v1.${profile}`;
  const read = `harbor.mangaread.chapters.v1.${profile}`;
  const data: Record<string, string> = { [progress]: '{"sharded":1}', [read]: '{"sharded":1}' };
  for (let i = 0; i < 32; i++) {
    data[`${progress}.bucket.${i}`] =
      i === 0
        ? JSON.stringify([{ id: "first", chapterId: "c1", updatedAt: 1 }])
        : i === 31
          ? JSON.stringify([{ id: "last", chapterId: "c2", updatedAt: 2 }])
          : "[]";
    data[`${read}.bucket.${i}`] = i === 5 ? JSON.stringify({ first: ["c1", "c2"] }) : "{}";
  }
  return data;
}

const mangaBackup = (data: Record<string, string>) => ({
  format: "harbor-backup" as const,
  version: 1 as const,
  app: "test",
  exportedAt: "",
  sections: ["manga" as const],
  data,
});

test("manga backups export portable history and restore older bucket backups to the active profile", async () => {
  const h = historyFixture();
  try {
    const source = partitionedHistory("p_source_test");
    for (const [k, v] of Object.entries(source)) h.storage.set(k, v);
    const exported = await h.backup.buildBackup(["manga"]);
    assert.equal(
      Object.keys(exported.data).some((k) => k.includes(".bucket.")),
      false,
    );
    assert.deepEqual(
      JSON.parse(exported.data["harbor.mangaread.v1.p_source_test"]).map((e: any) => e.id),
      ["last", "first"],
    );
    h.storage.clear();
    for (const [k, v] of Object.entries(partitionedHistory("p_target_test"))) h.storage.set(k, v);
    await h.backup.applyBackup(mangaBackup(source));
    assert.deepEqual(
      JSON.parse(h.storage.get("harbor.mangaread.v1.p_target_test")!).map((e: any) => e.id),
      ["last", "first"],
    );
    assert.deepEqual(JSON.parse(h.storage.get("harbor.mangaread.chapters.v1.p_target_test")!), {
      first: ["c1", "c2"],
    });
    assert.equal(
      [...h.storage.keys()].some((k) => k.includes(".bucket.") || k.includes("p_source_test")),
      false,
    );
  } finally {
    h.cleanup();
  }
});

test("incomplete bucket backup is rejected before touching destination history", async () => {
  const h = historyFixture();
  try {
    const source = partitionedHistory("p_source_test");
    delete source["harbor.mangaread.v1.p_source_test.bucket.31"];
    h.storage.set("harbor.mangaread.v1.p_target_test", '[{"id":"existing"}]');
    const before = [...h.storage];
    await assert.rejects(
      h.backup.applyBackup(mangaBackup(source)),
      /Incomplete manga history backup/,
    );
    assert.deepEqual([...h.storage], before);
  } finally {
    h.cleanup();
  }
});

test("failed history replacement preserves destination shards even during legacy full restore", async () => {
  const key = "harbor.mangaread.v1.p_target_test";
  const h = historyFixture(key);
  try {
    for (const [k, v] of Object.entries(partitionedHistory("p_target_test"))) h.storage.set(k, v);
    const before = [...h.storage].filter(([k]) => k === key || k.startsWith(key + ".bucket."));
    const incoming = mangaBackup({ "harbor.mangaread.v1.p_source_test": "[]" });
    await assert.rejects(
      h.backup.applyBackup({ ...incoming, sections: undefined }),
      /Could not restore manga history/,
    );
    assert.deepEqual(
      [...h.storage].filter(([k]) => k === key || k.startsWith(key + ".bucket.")),
      before,
    );
  } finally {
    h.cleanup();
  }
});
