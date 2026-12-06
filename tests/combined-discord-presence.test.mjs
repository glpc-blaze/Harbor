import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

function harness() {
  let now = 1_800_000_000_000;
  let seq = 0;
  const timers = new Map();
  const sent = [];
  const exports = {};
  const source = readFileSync(new URL("../src/lib/discord/presence.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  runInNewContext(outputText, {
    exports,
    Date: { now: () => now },
    window: {
      __TAURI_INTERNALS__: {},
      setTimeout(fn, ms) {
        timers.set(++seq, { fn, due: now + ms });
        return seq;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
    require(name) {
      if (name === "@tauri-apps/api/core")
        return { invoke: (cmd, args) => sent.push({ cmd, args }) };
      if (name === "@/lib/manga/title") return { stripColorTag: (x) => x };
      if (name === "./manga-cover")
        return { mangaDiscordCover: (x) => x, onMangaCoverResolved() {} };
      throw Error(name);
    },
  });
  async function advance(ms = 800) {
    const end = now + ms;
    while (true) {
      const next = [...timers].sort((a, b) => a[1].due - b[1].due)[0];
      if (!next || next[1].due > end) break;
      now = next[1].due;
      timers.delete(next[0]);
      next[1].fn();
    }
    now = end;
    await new Promise((resolve) => setImmediate(resolve));
  }
  const config = {
    enabled: true,
    hideTitle: false,
    showWhenPaused: true,
    showWhenBrowsing: true,
    showPoster: true,
    showTimestamp: true,
    showPartyJoin: true,
    showMusic: true,
    hideMusicWhenPaused: true,
  };
  const song = {
    title: "Blinding Lights",
    artist: "The Weeknd",
    paused: false,
    positionSec: 16,
    durationSec: 200,
    artwork: "https://example.org/album.png",
  };
  const manga = {
    mangaId: "berserk",
    title: "Berserk",
    chapter: "42",
    chapterLabel: "Chapter 42",
    page: 12,
    totalPages: 24,
    cover: "https://example.org/manga.png",
  };
  return {
    api: exports,
    config,
    song,
    manga,
    advance,
    now: () => now / 1000,
    last: () => sent.filter((x) => x.cmd === "discord_set_presence").at(-1)?.args.p,
    lastCommand: () => sent.at(-1)?.cmd,
    sentCount: () => sent.length,
  };
}

test("page and chapter changes preserve music timestamps, even after 60 seconds", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setReadingPresence(h.manga);
  h.api.setMusicPresence(h.song);
  await h.advance();
  const { startTs, endTs } = h.last();
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  await h.advance(60000);
  h.api.setReadingPresence({ ...h.manga, page: 13 });
  await h.advance();
  assert.equal(h.last().state, "Chapter 42, page 13/24 | The Weeknd");
  assert.equal(h.last().startTs, startTs);
  assert.equal(h.last().endTs, endTs);
  h.api.setReadingPresence({ ...h.manga, chapterLabel: "Chapter 43", page: 1 });
  await h.advance();
  assert.equal(h.last().startTs, startTs);
  h.api.setReadingPresence(null);
  await h.advance();
  assert.equal(h.last().details, "Blinding Lights");
  assert.equal(h.last().startTs, startTs);
});

test("paused music disappears after grace period; resume restores actual progress", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setReadingPresence(h.manga);
  h.api.setMusicPresence(h.song);
  await h.advance();
  h.api.setMusicPresence({ ...h.song, paused: true, positionSec: 40 });
  await h.advance();
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.match(h.last().state, /Paused/);
  assert.equal(h.last().startTs, undefined);
  h.api.setReadingPresence({ ...h.manga, page: 14 });
  await h.advance();
  await h.advance(2200);
  assert.equal(h.last().details, "Berserk");
  h.api.setMusicPresence({ ...h.song, positionSec: 40 });
  await h.advance();
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.ok(Math.abs(h.now() - h.last().startTs - 40) < 2);
  h.api.setMusicPresence({ ...h.song, positionSec: 95 });
  await h.advance();
  assert.ok(Math.abs(h.now() - h.last().startTs - 95) < 2);
});

test("hide paused off retains combined presence without running timestamps", async () => {
  const h = harness();
  h.api.configureDiscord({ ...h.config, hideMusicWhenPaused: false });
  h.api.setReadingPresence(h.manga);
  h.api.setMusicPresence({ ...h.song, paused: true });
  await h.advance(10000);
  h.api.setReadingPresence({ ...h.manga, page: 15 });
  await h.advance();
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.match(h.last().state, /page 15\/24 \| Paused/);
  assert.equal(h.last().startTs, undefined);
  assert.equal(h.last().endTs, undefined);
  h.api.configureDiscord({ ...h.config, hideMusicWhenPaused: false, showWhenPaused: false });
  await h.advance();
  assert.equal(h.last().details, "Berserk");
});

test("privacy and video / watch-party precedence remain intact", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setReadingPresence(h.manga);
  h.api.setMusicPresence(h.song);
  await h.advance();
  h.api.configureDiscord({ ...h.config, hideTitle: true });
  await h.advance();
  assert.equal(h.last().details, "Reading | Listening");
  assert.equal(h.last().posterUrl, undefined);
  h.api.configureDiscord({ ...h.config, showMusic: false });
  await h.advance();
  assert.equal(h.last().details, "Berserk");
  h.api.configureDiscord(h.config);
  h.api.setPlaybackPresence({ title: "Movie", paused: false, positionSec: 0, durationSec: 120 });
  await h.advance();
  assert.equal(h.last().details, "Movie");
  h.api.setPlaybackPresence(null);
  h.api.setPartyPresence({ id: "party", size: 2 });
  await h.advance();
  assert.match(h.last().details, /^Watch Party/);
});

test("private reader clears RPC immediately and prevents every fallback until exit", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setBrowsePresence({ details: "Browsing manga" });
  await h.advance();
  assert.equal(h.last().details, "Browsing manga");
  h.api.setReadingPresence(h.manga);
  await h.advance();
  assert.equal(h.last().details, "Berserk");
  h.api.setPrivateReaderPresence(true);
  await h.advance(0);
  assert.equal(h.lastCommand(), "discord_clear");
  const count = h.sentCount();
  h.api.setReadingPresence({ ...h.manga, page: 14 });
  h.api.setBrowsePresence({ details: "Browsing manga" });
  h.api.setMusicPresence(h.song);
  h.api.setPartyPresence({ id: "party", size: 2 });
  await h.advance(10000);
  assert.equal(h.sentCount(), count);
  h.api.setMusicPresence(null);
  h.api.setPartyPresence(null);
  h.api.setPrivateReaderPresence(false);
  await h.advance();
  assert.equal(h.last().details, "Browsing manga");
  h.api.setPrivateReaderPresence(true);
  await h.advance(0);
  assert.equal(h.lastCommand(), "discord_clear");
  h.api.setPrivateReaderPresence(false);
  h.api.setReadingPresence({ ...h.manga, page: 15 });
  await h.advance();
  assert.equal(h.last().details, "Berserk");
  assert.match(h.last().state, /page 15\/24/);
});
