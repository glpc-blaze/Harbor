import assert from "node:assert/strict";
import test from "node:test";
import {
  selectionContextFor,
  selectionHint,
  fileIdentityFromStream,
  expectedEpisodeFromHint,
} from "../src/lib/streams/selection.ts";
import { resolveViaDebrids } from "../src/lib/streams/resolve.ts";
import type { ParsedStream } from "../src/lib/streams/types.ts";
import type { DebridStore } from "../src/lib/debrid/types.ts";

const stream = {
  infoHash: "ABC",
  size: 200,
  behaviorHints: { filename: "episode.mkv", videoSize: 100 },
  cached: {},
} as ParsedStream;
const hint = { season: 2, episode: 3 };

test("derives scope, provenance and media kind without making a picker decision", () => {
  const manual = selectionContextFor(stream, hint, { userCommitted: true });
  assert.equal(manual.scope, "file");
  assert.equal(manual.provenance, "manual");
  const indexed = selectionContextFor({ ...stream, fileIdx: 0 }, hint);
  assert.equal(indexed.scope, "episode");
  assert.equal(indexed.provenance, "addon-index");
  assert.equal(selectionContextFor(stream, hint).provenance, "pack");
  const fallback = selectionContextFor(stream);
  assert.equal(fallback.scope, "episode");
  assert.equal(fallback.provenance, "fallback");
  assert.equal(fallback.mediaKind, "movie");
  assert.equal(manual.mediaKind, "series");
});

test("maps expected episode and declared file identity and round trips hints", () => {
  const selection = selectionContextFor({ ...stream, fileIdx: 0 }, hint);
  assert.deepEqual(selection.expected, hint);
  assert.deepEqual(selectionHint(selection), hint);
  assert.deepEqual(selection.file, {
    infoHash: "ABC",
    fileIdx: 0,
    name: "episode.mkv",
    sizeBytes: 100,
  });
  assert.deepEqual(fileIdentityFromStream({ ...stream, behaviorHints: { fileName: "alt.mkv" } }), {
    infoHash: "ABC",
    name: "alt.mkv",
    sizeBytes: 200,
  });
  assert.equal(fileIdentityFromStream({ ...stream, infoHash: undefined }), undefined);
  assert.equal(expectedEpisodeFromHint({ season: 1, episode: null }), undefined);
});

test("debrid resolver forwards the same selection object", async () => {
  const selection = selectionContextFor(stream, hint);
  let received: unknown;
  const debrid = {
    slug: "realdebrid",
    playableUrl: async (...args: unknown[]) => {
      received = args[5];
      return { ok: true, data: { url: "https://example.test/video" } };
    },
  } as unknown as DebridStore;
  const result = await resolveViaDebrids(
    "ABC",
    undefined,
    { realdebrid: true },
    [debrid],
    new AbortController().signal,
    false,
    {},
    hint,
    false,
    undefined,
    selection,
  );
  assert.equal(result.ok, true);
  assert.equal(received, selection);
});
