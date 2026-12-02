// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import "./_localstorage-stub.ts";

// A Rust user-data.json behind a fake Tauri bridge.
let userDataFile: string | null = null;
(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
  invoke: async (cmd: string, args: { content?: string }) => {
    if (cmd === "user_data_read") return userDataFile;
    if (cmd === "user_data_write") {
      userDataFile = args.content ?? null;
      return null;
    }
    throw new Error(`unexpected command ${cmd}`);
  },
  transformCallback: () => 0,
};

const store = await import("../src/lib/durable-store.ts");
const recovery = await import("../src/lib/storage-recovery.ts");
await store.loadDurableStore();
const fileKeys = () => JSON.parse(userDataFile ?? "{}") as Record<string, string>;

// Every stored key of one area, as an existing user has them in localStorage before the update.
const AREAS: Record<string, string[]> = {
  history: [
    "harbor.playback-history.v1.p1",
    "harbor.watchlist.v1.p1",
    "harbor.watchlist.v1",
    "harbor.manualwatched.v1.p1",
    "harbor.manualunwatched.v1.p1",
    "harbor.manualwatched.meta.v1.p1",
    "harbor.manualwatched.dismissed.v1.p1",
    "harbor.manualunwatched.at.v1.p1",
    "harbor.manualwatched.at.v1.p1",
    "harbor.manualwatched.fromremote.v1.p1",
    "harbor.manualwatched.v1.nuvio.2",
  ],
  lists: [
    "harbor.customlists.v1",
    "harbor.customlists.v1.p2",
    "harbor.mangalists.v1",
    "harbor.collections.v1",
    "harbor.collections.p2",
    "harbor.favorites.v1.p1",
    "harbor.mangafav.v1.p1",
    "harbor.charfavorites.v1.p1",
    "harbor.localcw.v1.p1",
    "harbor.localcw.private.v1.p1",
    "harbor.library.local.removed.v1",
    "harbor.hiddenepisodes.v1",
  ],
  ratings: ["harbor.ratings.v1", "harbor.ratings.p2", "harbor.ratings.imports.v1"],
  manga: ["harbor.mangaread.v1.p1", "harbor.mangaread.chapters.v1.p1"],
  bookmarks: [
    "harbor.mangabookmarks.v1.p1",
    "harbor.ebook.bookmarks.v1.p1.book-1",
    "harbor.ebook.annotations.v1.p1.book-1",
  ],
  games: ["harbor.games.saved.v1:p1"],
  preferences: [
    "harbor.games.collections.v1:p1",
    "harbor.games.steam-imports.v1:p1",
    "harbor.games.presentation.v1:p1",
    "harbor.games.custom.v1:p1",
    "harbor.games.notes.v1:p1:game-1",
    "harbor.installed-addons.p1",
    "harbor.addons.disabled.p1",
    "harbor.addonOrder",
    "harbor.iptv.favorites.v2",
    "harbor.iptv.pins.v1",
    "harbor.iptv.groupPrefs.v1",
    "harbor.iptv.countryPrefs.v1",
    "harbor.sports.reminders.v1",
    "harbor.sports.sources.v1",
    "harbor.feed.saved",
    "harbor.feed.blocked",
    "harbor.pinnedcatalogs.v1",
    "harbor.detailLayout",
    "harbor.sub.presets.v1",
    "harbor.custom-hover.v1",
    "harbor.music.listening-profiles.v1",
    "harbor.media-server.connections.v1",
    "harbor.auto-download.v1",
    "harbor.kids.learn.v1",
  ],
};
// Caches and per-device state next to them that must stay out of the file.
const LOCAL_ONLY = [
  "harbor.watchlist.aggregate.v1.p1",
  "harbor.playback-online-source.v1.p1",
  "harbor.mangalists.migrated.v1",
  "harbor.ratingposters.v1",
  "harbor.manga.match.mal.v2.p1",
  "harbor.ebook.progress.v1.p1.book-1.ch-1",
  "harbor.ebook.resume.v1.p1.book-1",
  "harbor.feed.skipped",
  "harbor.addonOrderBackups",
  "harbor.addons.seeded.v1",
  "harbor.media-server.token.v1",
  "harbor.omdb.v1",
];

for (const [area, keys] of Object.entries(AREAS)) {
  test(`${area}: an existing user's data reaches user-data.json unchanged and comes back after a WebView wipe`, async () => {
    localStorage.clear();
    userDataFile = null;
    const values = Object.fromEntries(keys.map((key, i) => [key, JSON.stringify({ key, i })]));
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
    for (const key of LOCAL_ONLY) localStorage.setItem(key, "cache");
    const first = await import(`../src/lib/durable-store.ts?first=${area}`);
    await first.loadDurableStore();
    assert.deepEqual(fileKeys(), values);
    localStorage.clear();
    const after = await import(`../src/lib/durable-store.ts?after=${area}`);
    await after.loadDurableStore();
    for (const [key, value] of Object.entries(values))
      assert.equal(localStorage.getItem(key), value, key);
    for (const key of LOCAL_ONLY) assert.equal(localStorage.getItem(key), null, key);
  });

  test(`${area}: quota recovery never prunes its keys`, () => {
    for (const key of keys) assert.equal(store.isDurableKey(key), true, key);
    localStorage.clear();
    for (const key of keys) localStorage.setItem(key, "[]");
    recovery.freeStorageSpace();
    for (const key of keys) assert.equal(localStorage.getItem(key), "[]", key);
  });
}

test("history: dismissing a watched mark reaches user-data.json", async () => {
  localStorage.clear();
  localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({ activeId: "p1", profiles: [{ id: "p1", isPrimary: true }] }),
  );
  await store.flushDurableStore();
  const watched = await import("../src/lib/manual-watched.ts");
  watched.dismissManualWatched("tt0903747");
  await store.flushDurableStore();
  assert.match(fileKeys()["harbor.manualwatched.dismissed.v1.p1"] ?? "", /tt0903747/);
});

test("lists: removing a local file from the library reaches user-data.json", async () => {
  localStorage.clear();
  await store.flushDurableStore();
  const removals = await import("../src/lib/local-library/removals.ts");
  removals.rememberLocalRemovals(["D:/Movies/Heat (1995).mkv"]);
  await store.flushDurableStore();
  assert.match(fileKeys()["harbor.library.local.removed.v1"] ?? "", /heat \(1995\)\.mkv/);
  removals.clearLocalRemovals();
  await store.flushDurableStore();
  assert.equal(fileKeys()["harbor.library.local.removed.v1"], undefined);
});
