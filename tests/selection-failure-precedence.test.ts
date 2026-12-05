import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseResolveFailure,
  resolveStream,
  type AttemptDiagnostic,
} from "../src/lib/streams/resolve.ts";
import type { SelectionContext } from "../src/lib/streams/selection.ts";
import type { ParsedStream } from "../src/lib/streams/types.ts";
import type { DebridStore } from "../src/lib/debrid/types.ts";

const diagnostic = (over: Partial<AttemptDiagnostic>): AttemptDiagnostic => ({
  slug: "tb",
  stage: "provider",
  code: "not-cached",
  verified: false,
  ...over,
});

const episodeSelection: SelectionContext = {
  mediaKind: "series",
  scope: "episode",
  provenance: "pack",
  expected: { season: 2, episode: 5 },
};

const fileSelection: SelectionContext = {
  mediaKind: "movie",
  scope: "file",
  provenance: "manual",
  file: { infoHash: "ABC", name: "Movie.Part2.mkv" },
};

test("a validated stubbed link keeps its own code over later failures", () => {
  assert.equal(
    chooseResolveFailure([
      diagnostic({ stage: "validate", code: "stub-or-error-video", verified: true }),
      diagnostic({ stage: "link", code: "link-failure", verified: true }),
    ]),
    "stub-or-error-video",
  );
});

test("a verified link failure wins over provider-stage failures", () => {
  assert.equal(
    chooseResolveFailure([
      diagnostic({ code: "not-cached" }),
      diagnostic({ stage: "link", code: "link-failure", verified: true }),
    ]),
    "link-failure",
  );
});

test("a verified provider failure is provider-failure", () => {
  assert.equal(
    chooseResolveFailure([diagnostic({ stage: "provider", verified: true })]),
    "provider-failure",
  );
});

test("file scope reports a selection failure as exact-file-unavailable", () => {
  assert.equal(
    chooseResolveFailure(
      [diagnostic({ stage: "select", code: "exact-file-unavailable" })],
      fileSelection,
    ),
    "exact-file-unavailable",
  );
});

test("series scope reports an unconfirmed episode as episode-unconfirmed", () => {
  assert.equal(
    chooseResolveFailure(
      [diagnostic({ stage: "select", code: "episode-unconfirmed" })],
      episodeSelection,
    ),
    "episode-unconfirmed",
  );
});

test("nothing verified still reports a debrid problem", () => {
  assert.equal(chooseResolveFailure([diagnostic({ code: "not-cached" })]), "provider-failure");
});

type Harness = {
  resolve: (selection?: SelectionContext, stream?: Partial<ParsedStream>) => Promise<any>;
  calls: { args: unknown[][] };
};

function harness(
  fail: { ok: false; code: string; status?: number; raw?: unknown } | null,
): Harness {
  const calls = { args: [] as unknown[][] };
  const debrid = {
    slug: "tb",
    name: "TorBox",
    playableUrl: async (...args: unknown[]) => {
      calls.args.push(args);
      if (fail) return { status: 0, ...fail };
      return { ok: true, data: { url: "https://cdn.invalid/file", filesize: 1024 ** 3 } };
    },
  } as unknown as DebridStore;
  return {
    calls,
    resolve: (selection, stream) =>
      resolveStream(
        {
          infoHash: "ABC",
          cached: { tb: true },
          ...stream,
        } as ParsedStream,
        [debrid],
        new AbortController().signal,
        true,
        false,
        { season: 2, episode: 5 },
        false,
        false,
        selection,
      ),
  };
}

test("resolveStream keeps diagnostics on a provider failure", async () => {
  const h = harness({ ok: false, code: "not-cached", status: 404, raw: { reason: "cold" } });
  const result = await h.resolve(episodeSelection, {
    behaviorHints: { filename: "Show.S02E05.mkv" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "provider-failure");
  assert.equal(result.diagnostics.length, 1);
  const [diag] = result.diagnostics;
  assert.equal(diag.slug, "tb");
  assert.equal(diag.stage, "provider");
  assert.equal(diag.code, "not-cached");
  assert.equal(diag.status, 404);
  assert.equal(diag.verified, false);
  assert.deepEqual(diag.raw, { reason: "cold" });
});

test("resolveStream reports a link failure after a file was selected", async () => {
  const h = harness({ ok: false, code: "link-failure", status: 502, raw: { detail: "no link" } });
  const result = await h.resolve(episodeSelection, {
    behaviorHints: { filename: "Show.S02E05.mkv" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "link-failure");
  assert.equal(result.diagnostics[0].stage, "link");
  assert.equal(result.diagnostics[0].verified, true);
  assert.equal(result.diagnostics[0].status, 502);
});

test("resolveStream reports exact-file-unavailable for a file-scope selection failure", async () => {
  const h = harness({ ok: false, code: "exact-file-unavailable" });
  const result = await h.resolve(fileSelection, { behaviorHints: { filename: "Movie.Part2.mkv" } });
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
  assert.equal(result.diagnostics[0].stage, "select");
});

test("resolveStream reports episode-unconfirmed for a series selection failure", async () => {
  const h = harness({ ok: false, code: "episode-unconfirmed" });
  const result = await h.resolve(episodeSelection, {
    behaviorHints: { filename: "Show.S02E05.mkv" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "episode-unconfirmed");
  assert.equal(result.diagnostics[0].stage, "select");
});

test("resolveStream keeps a validation failure as stub-or-error-video", async () => {
  const debrid = {
    slug: "tb",
    name: "TorBox",
    playableUrl: async () => ({
      ok: true,
      data: { url: "https://cdn.invalid/stub", filesize: 1024 },
    }),
  } as unknown as DebridStore;
  const result = await resolveStream(
    { infoHash: "ABC", cached: { tb: true } } as ParsedStream,
    [debrid],
    new AbortController().signal,
    true,
    false,
    { season: 2, episode: 5 },
    false,
    false,
    episodeSelection,
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "stub-or-error-video");
  assert.equal(result.diagnostics[0].stage, "validate");
  assert.equal(result.diagnostics[0].verified, true);
});

test("a series episode accepts its per-file size instead of the pack size", async () => {
  const h = harness(null);
  const result = await h.resolve(episodeSelection, {
    size: 40 * 1024 ** 3,
    behaviorHints: { filename: "Show.S02E05.mkv", videoSize: 1024 ** 3 },
  });
  assert.equal(result.ok, true);
  assert.equal(result.readiness?.exactUrlValidated, true);
});

test("a series episode ignores the pack size when the file size is unknown", async () => {
  const h = harness(null);
  const result = await h.resolve(episodeSelection, {
    size: 40 * 1024 ** 3,
    behaviorHints: { filename: "Show.S02E05.mkv" },
  });
  // The 1 GiB link is far below 40% of the pack; only the pack size would reject it.
  assert.equal(result.ok, true);
});

test("a movie title still uses the stream size for the stub guard", async () => {
  const h = harness(null);
  const result = await h.resolve(
    { mediaKind: "movie", scope: "title", provenance: "fallback" },
    { size: 40 * 1024 ** 3, behaviorHints: { filename: "Movie.mkv" } },
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "stub-or-error-video");
});
