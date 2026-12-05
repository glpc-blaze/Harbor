import assert from "node:assert/strict";
import test from "node:test";
import {
  episodeSpanContains,
  episodeSpanLabel,
  hasRejectedEpisodeSpan,
  parseEpisodeSpan,
} from "../src/lib/episode-span.ts";
import { parseFilename } from "../src/lib/local-library.ts";
import {
  correctedEpisodeFileIndex,
  episodeVariantMatch,
  matchEpisodeFileIndex,
} from "../src/lib/streams/episode-file.ts";

for (const filename of [
  "Show.S01E01E02.mkv",
  "Show S1E1-E2.mp4",
  "Show.S01E01-02.mkv",
  "Show.1x01-02.mkv",
]) {
  test(`parses dual episode ${filename}`, () => {
    assert.deepEqual(parseEpisodeSpan(filename), { season: 1, episode: 1, episodeEnd: 2 });
    assert.equal(parseFilename(filename).episodeEnd, 2);
  });
}

test("parses the reported Mr Robot filename as a dual-episode show", () => {
  assert.deepEqual(parseFilename("Mr.Robot.S02E01E02.1080p.BluRay.x265.10Bit.6CH-Pahe.in.mkv"), {
    title: "Mr Robot",
    year: null,
    type: "show",
    season: 2,
    episode: 1,
    episodeEnd: 2,
    resolution: "1080p",
  });
});

test("single episodes use the same start and end", () => {
  assert.deepEqual(parseEpisodeSpan("Show.S02E007.1080p.mkv"), {
    season: 2,
    episode: 7,
    episodeEnd: 7,
  });
});

test("classifies season extras without an episode token as Specials", () => {
  assert.deepEqual(parseFilename("Key.and.Peele.S03.EXTRAS.720p.BluRay.x264.mkv"), {
    title: "Key and Peele",
    year: null,
    type: "show",
    season: 0,
    episode: 3,
    episodeEnd: 3,
    resolution: "720p",
  });
});

test("rejects reversed, non-consecutive, cross-season, and bare-number ranges", () => {
  for (const filename of [
    "S01E02-E01.mkv",
    "S01E01-E03.mkv",
    "S01E01-S02E02.mkv",
    "Show.01-02.1080p.mkv",
    "Show.2025-2026.mkv",
  ]) {
    assert.equal(parseEpisodeSpan(filename), null, filename);
  }
});

test("a rejected multi-token range matches no episode", () => {
  const name = "Show.S01E01-S02E02.mkv";
  assert.equal(matchEpisodeFileIndex([name], { season: 2, episode: 2 }), -1);
  assert.equal(matchEpisodeFileIndex([name], { season: 1, episode: 1 }), -1);
  assert.equal(episodeVariantMatch(name, 2, 2), false);
  assert.equal(episodeVariantMatch(name, 1, 1), false);
});

test("rejected range notation is recognized without a valid span", () => {
  for (const name of ["Show.S01E01-E04.mkv", "Show.1x02-05.mkv", "Show.S01E01-S02E02.mkv"]) {
    assert.equal(hasRejectedEpisodeSpan(name), true, name);
  }
  for (const name of [
    "Show.S01E01-E02.mkv",
    "Show.S01E01E02.mkv",
    "Show.S00E03.mkv",
    "Show.1x02.mkv",
    "Show.S02E05.mkv",
  ]) {
    assert.equal(hasRejectedEpisodeSpan(name), false, name);
  }
});

test("a rejected episode range matches no file", () => {
  assert.equal(matchEpisodeFileIndex(["Show.S01E01-E04.mkv"], { season: 1, episode: 1 }), -1);
  assert.equal(matchEpisodeFileIndex(["Show.1x02-05.mkv"], { season: 1, episode: 2 }), -1);
  assert.equal(episodeVariantMatch("Show.S01E01-E04.mkv", 1, 1), false);
  assert.equal(episodeVariantMatch("Show.1x02-05.mkv", 1, 2), false);
});

test("a rejected range is not rescued by a season folder and bare episode name", () => {
  assert.equal(
    matchEpisodeFileIndex(["Season 01/E01 - Show.S01E01-E04.mkv"], { season: 1, episode: 1 }),
    -1,
  );
  assert.equal(
    matchEpisodeFileIndex(["Season 01/E01 - Show.S00E03.S00E05.mkv"], { season: 1, episode: 1 }),
    -1,
  );
  assert.equal(matchEpisodeFileIndex(["Season 01/E01.mkv"], { season: 1, episode: 1 }), 0);
});

test("valid explicit episode tokens still match", () => {
  assert.equal(matchEpisodeFileIndex(["Show.S00E03.mkv"], { season: 0, episode: 3 }), 0);
  assert.equal(matchEpisodeFileIndex(["Show.S01E01E02.mkv"], { season: 1, episode: 2 }), 0);
  assert.equal(matchEpisodeFileIndex(["Show.S01E01-E02.mkv"], { season: 1, episode: 2 }), 0);
  assert.equal(matchEpisodeFileIndex(["Show.1x02.mkv"], { season: 1, episode: 2 }), 0);
});

test("containment and file selection include either covered episode", () => {
  const span = parseEpisodeSpan("Show.S01E01-E02.mkv")!;
  assert.equal(episodeSpanContains(span, 1, 1), true);
  assert.equal(episodeSpanContains(span, 1, 2), true);
  assert.equal(episodeSpanContains(span, 1, 3), false);
  assert.equal(episodeVariantMatch("Show.S01E01-E02.mkv", 1, 2), true);
  assert.equal(
    matchEpisodeFileIndex(["Show.S01E01-E02.mkv", "Show.S01E03.mkv"], { season: 1, episode: 2 }),
    0,
  );
  assert.equal(episodeSpanLabel(span), "S01E01–E02");
});

const seasonPack = [1, 2, 3, 4].map(
  (e) => `The.Summer.I.Turned.Pretty.S02E0${e}.1080p.AMZN.WEBRip.x265-edge2020.mkv`,
);

test("a season-pack file index naming another episode is corrected", () => {
  assert.equal(correctedEpisodeFileIndex(seasonPack, 0, { season: 2, episode: 3 }), 2);
});

test("a file index that names the requested episode is kept", () => {
  assert.equal(correctedEpisodeFileIndex(seasonPack, 2, { season: 2, episode: 3 }), 2);
});

test("the addon file index is kept when no file names the requested episode", () => {
  assert.equal(correctedEpisodeFileIndex(seasonPack, 0, { season: 1, episode: 15 }), 0);
  assert.equal(correctedEpisodeFileIndex(["Show.Part.One.mkv"], 0, { season: 2, episode: 3 }), 0);
  assert.equal(correctedEpisodeFileIndex(seasonPack, 0, undefined), 0);
});

test("file selection never returns a subtitle or other non-video match", () => {
  assert.equal(
    matchEpisodeFileIndex(["Show.S02E03.srt", "Show.S02E04.mkv"], { season: 2, episode: 3 }),
    -1,
  );
  assert.equal(
    matchEpisodeFileIndex(["Show.S02E03.srt", "Show.S02E03.mkv"], { season: 2, episode: 3 }),
    1,
  );
});

test("a bare episode file name counts only directly inside a season folder", () => {
  const names = [
    "Show/Season 1/03.mkv",
    "Show/S02/E03.mkv",
    "Show/Season 2/Extras/03.mkv",
    "Show/Season 2/Episode 04.mkv",
  ];
  assert.equal(matchEpisodeFileIndex(names, { season: 2, episode: 3 }), 1);
  assert.equal(matchEpisodeFileIndex(names, { season: 2, episode: 4 }), 3);
  assert.equal(matchEpisodeFileIndex(names, { season: 1, episode: 3 }), 0);
  assert.equal(matchEpisodeFileIndex(["Show/Extras/03.mkv"], { season: 1, episode: 3 }), -1);
});

test("a folder naming a season pack does not override the file name", () => {
  const names = ["Show.S02E01-E02/Show.S02E01.mkv", "Show.S02E01-E02/Show.S02E02.mkv"];
  assert.equal(matchEpisodeFileIndex(names, { season: 2, episode: 2 }), 1);
});

test("a season-folder file index naming another episode is corrected", () => {
  const pack = ["Show/Season 1/01.mkv", "Show/Season 2/01.mkv", "Show/Season 2/02.mkv"];
  assert.equal(correctedEpisodeFileIndex(pack, 0, { season: 2, episode: 2 }), 2);
  assert.equal(correctedEpisodeFileIndex(pack, 2, { season: 2, episode: 2 }), 2);
});
