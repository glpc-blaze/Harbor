import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseResolveFailure,
  resolveStream,
  resolveViaDebrids,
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

test("actionable provider codes outrank the generic provider failure", () => {
  for (const code of ["unauthorized", "not-premium", "rate-limited", "traffic-limit"]) {
    assert.equal(chooseResolveFailure([diagnostic({ code })]), code);
  }
});

test("an actionable code wrapped as a link failure still surfaces", () => {
  assert.equal(
    chooseResolveFailure([
      diagnostic({
        stage: "link",
        code: "link-failure",
        cause: "rate-limited",
        status: 429,
        verified: true,
      }),
    ]),
    "rate-limited",
  );
});

test("a verified link failure outranks a later provider account error", () => {
  assert.equal(
    chooseResolveFailure([
      diagnostic({ stage: "link", code: "link-failure", verified: true }),
      diagnostic({ code: "unauthorized", status: 401 }),
    ]),
    "link-failure",
  );
});

test("a selection failure outranks a later provider account error", () => {
  assert.equal(
    chooseResolveFailure(
      [
        diagnostic({ stage: "select", code: "episode-unconfirmed" }),
        diagnostic({ code: "unauthorized", status: 401 }),
      ],
      episodeSelection,
    ),
    "episode-unconfirmed",
  );
});

test("a plain link failure outranks an actionable link cause from another provider", () => {
  assert.equal(
    chooseResolveFailure([
      diagnostic({ stage: "link", code: "link-failure", verified: true }),
      diagnostic({
        stage: "link",
        code: "link-failure",
        cause: "rate-limited",
        status: 429,
        verified: true,
      }),
    ]),
    "link-failure",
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

test("a single provider's own code is preserved", () => {
  for (const code of [
    "not-cached",
    "still-downloading",
    "magnet-error",
    "no-video-file",
    "network-error",
  ]) {
    assert.equal(chooseResolveFailure([diagnostic({ code })]), code);
  }
});

test("mixed provider codes fall back to provider-failure", () => {
  assert.equal(
    chooseResolveFailure([
      diagnostic({ code: "not-cached" }),
      diagnostic({ slug: "rd", code: "network-error" }),
    ]),
    "provider-failure",
  );
});

test("an engine fallback diagnostic does not hide a single provider code", () => {
  assert.equal(
    chooseResolveFailure([
      diagnostic({ code: "not-cached" }),
      diagnostic({ slug: "engine", stage: "provider", code: "engine-not-ready" }),
    ]),
    "not-cached",
  );
});

type Harness = {
  resolve: (selection?: SelectionContext, stream?: Partial<ParsedStream>) => Promise<any>;
  calls: { args: unknown[][] };
};

function harness(
  fail: { ok: false; code: string; status?: number; raw?: unknown } | null,
  opts: { allowP2pFallback?: boolean } = {},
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
          cached: opts.allowP2pFallback ? {} : { tb: true },
          ...stream,
        } as ParsedStream,
        [debrid],
        new AbortController().signal,
        true,
        false,
        { season: 2, episode: 5 },
        opts.allowP2pFallback ?? false,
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
  assert.equal(result.code, "not-cached");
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

test("a file-scope series ignores the pack size", async () => {
  const h = harness(null);
  const result = await h.resolve(
    {
      mediaKind: "series",
      scope: "file",
      provenance: "manual",
      file: { infoHash: "ABC", name: "Show.S02E05.mkv" },
    },
    { size: 40 * 1024 ** 3, behaviorHints: { filename: "Show.S02E05.mkv" } },
  );
  assert.equal(result.ok, true);
});

test("a debrid link failure survives a later engine failure", async () => {
  const h = harness({ ok: false, code: "link-failure", status: 502 }, { allowP2pFallback: true });
  const result = await h.resolve(episodeSelection, {
    behaviorHints: { filename: "Show.S02E05.mkv" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "link-failure");
  assert.ok(result.diagnostics.some((d: AttemptDiagnostic) => d.slug === "engine"));
});

test("an engine-only failure returns the engine code", async () => {
  const result = await resolveStream(
    { infoHash: "ABC" } as ParsedStream,
    [],
    new AbortController().signal,
    true,
    false,
    { season: 2, episode: 5 },
    true,
    false,
    episodeSelection,
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "engine-not-ready");
  assert.deepEqual(
    result.diagnostics.map((d: AttemptDiagnostic) => [d.slug, d.stage]),
    [["engine", "provider"]],
  );
});

test("an aborted resolve keeps the diagnostics it already gathered", async () => {
  const controller = new AbortController();
  const debrids = [
    {
      slug: "tb",
      name: "TorBox",
      playableUrl: async () => ({ ok: false, code: "not-cached", status: 0 }),
    },
    {
      slug: "rd",
      name: "Real-Debrid",
      playableUrl: async () => {
        controller.abort();
        return { ok: false, code: "aborted", status: 0 };
      },
    },
  ] as unknown as DebridStore[];
  const result = await resolveStream(
    { infoHash: "ABC", cached: { tb: true, rd: true } } as ParsedStream,
    debrids,
    controller.signal,
    true,
    false,
    { season: 2, episode: 5 },
    false,
    false,
    episodeSelection,
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "aborted");
  assert.equal(result.diagnostics?.length, 1);
  assert.equal(result.diagnostics?.[0].code, "not-cached");
});

test("resolveViaDebrids keeps diagnostics when aborted", async () => {
  const controller = new AbortController();
  const debrids = [
    {
      slug: "tb",
      name: "TorBox",
      playableUrl: async () => ({ ok: false, code: "timeout", status: 0 }),
    },
    {
      slug: "rd",
      name: "Real-Debrid",
      playableUrl: async () => {
        controller.abort();
        return { ok: false, code: "aborted", status: 0 };
      },
    },
  ] as unknown as DebridStore[];
  const result = await resolveViaDebrids(
    "ABC",
    undefined,
    { tb: true, rd: true },
    debrids,
    controller.signal,
    true,
    {},
    { season: 2, episode: 5 },
    false,
    undefined,
    episodeSelection,
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "aborted");
  assert.equal(result.diagnostics?.length, 1);
  assert.equal(result.diagnostics?.[0].code, "timeout");
});

test("a file-scoped retry with no name or provider id fails closed", async () => {
  let calls = 0;
  const debrid = {
    slug: "tb",
    name: "TorBox",
    playableUrl: async () => {
      calls += 1;
      return { ok: true, data: { url: "https://cdn.invalid/file" } };
    },
  } as unknown as DebridStore;
  const result = await resolveViaDebrids(
    "ABC",
    undefined,
    { tb: true },
    [debrid],
    new AbortController().signal,
    true,
    {},
    undefined,
    false,
    undefined,
    {
      mediaKind: "movie",
      scope: "file",
      provenance: "manual",
      file: { infoHash: "ABC" },
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "exact-file-unavailable");
  assert.equal(calls, 0, "no provider may substitute another file");
});

test("a file-scoped retry reaches the provider with its verified identity", async () => {
  const received: unknown[] = [];
  const debrid = {
    slug: "tb",
    name: "TorBox",
    playableUrl: async (...args: unknown[]) => {
      received.push(args);
      return { ok: true, data: { url: "https://cdn.invalid/file" } };
    },
  } as unknown as DebridStore;
  const selection: SelectionContext = {
    mediaKind: "movie",
    scope: "file",
    provenance: "manual",
    file: {
      infoHash: "ABC",
      provider: "tb",
      providerFileId: "11",
      torrentPath: "Movie/Movie.Part2.mkv",
      name: "Movie.Part2.mkv",
    },
  };
  const result = await resolveViaDebrids(
    "ABC",
    undefined,
    { tb: true },
    [debrid],
    new AbortController().signal,
    true,
    {},
    undefined,
    false,
    "Movie.Part2.mkv",
    selection,
  );
  assert.equal(result.ok, true);
  assert.equal(received.length, 1);
  assert.equal(received[0][4], "Movie.Part2.mkv");
  assert.equal(received[0][5], selection);
});

test("an actionable provider code is returned instead of provider-failure", async () => {
  const h = harness({ ok: false, code: "unauthorized", status: 401 });
  const result = await h.resolve(episodeSelection, {
    behaviorHints: { filename: "Show.S02E05.mkv" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unauthorized");
});
