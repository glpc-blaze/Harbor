import assert from "node:assert/strict";
import test from "node:test";
import {
  getPreparedDebridLink,
  prepareCachedDebridStreams,
} from "../src/lib/debrid/playback-preparation.ts";
import type { DebridStore } from "../src/lib/debrid/types.ts";
import type { ScoredStream } from "../src/lib/streams/types.ts";

const hint = { season: 2, episode: 5 };

function encode(filename: string): ScoredStream {
  return {
    infoHash: "abcdef0123456789abcdef0123456789abcdef01",
    behaviorHints: { filename },
    cacheVerified: { tb: true },
    addonId: "fixture",
    addonName: "Fixture",
  } as unknown as ScoredStream;
}

test("a prepared link for one encode is not reused for another encode of the same episode", async () => {
  let calls = 0;
  const debrid = {
    slug: "tb",
    name: "TorBox",
    playableUrl: async () => {
      calls += 1;
      return {
        ok: true,
        data: { url: "https://cdn.invalid/720p", filename: "Show.S02E05.720p.mkv" },
      };
    },
  } as unknown as DebridStore;
  const signal = new AbortController().signal;
  const sd = encode("Show.S02E05.720p.mkv");
  const hd = encode("Show.S02E05.1080p.mkv");

  await prepareCachedDebridStreams([sd], [debrid], hint, signal);
  assert.equal(calls, 1);
  assert.equal(
    (await getPreparedDebridLink(sd, debrid, hint, signal))?.url,
    "https://cdn.invalid/720p",
  );
  assert.equal(await getPreparedDebridLink(hd, debrid, hint, signal), null);
});
