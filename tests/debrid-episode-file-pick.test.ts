import assert from "node:assert/strict";
import test from "node:test";
import { pickEpisodeFile } from "../src/lib/streams/episode-file.ts";
import { playError, translatePickerError } from "../src/views/play-picker/picker-utils.ts";

type File = { name: string; size: number };

const fields = {
  name: (f: File) => f.name,
  size: (f: File) => f.size,
  isVideo: (name: string) => /\.(mkv|mp4)$/i.test(name),
};

const pick = (files: File[], fileIdx: number | undefined, season?: number, episode?: number) =>
  pickEpisodeFile(
    files,
    fileIdx,
    season == null ? undefined : { season, episode: episode ?? null },
    fields,
  );

const pack: File[] = [
  { name: "Show - 01.mkv", size: 1000 },
  { name: "Show - 02.mkv", size: 1000 },
  { name: "Show - 03.mkv", size: 1000 },
  { name: "Show - 04.mkv", size: 5000 },
];

test("a series episode with no matching file is not replaced by the largest file", () => {
  assert.deepEqual(pick(pack, undefined, 2, 5), { ok: false, code: "episode-unconfirmed" });
});

test("movies keep the largest-file rule", () => {
  assert.deepEqual(pick(pack, undefined), { ok: true, file: pack[3] });
});

test("an index naming another episode is ignored for the matching file", () => {
  const files = [
    { name: "Show.S01E05.mkv", size: 1 },
    { name: "Show.S02E05.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 0, 2, 5), { ok: true, file: files[1] });
});

test("an index naming another episode with no match fails instead of playing it", () => {
  const files = [
    { name: "Show.S01E05.mkv", size: 1 },
    { name: "Show.S01E06.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 0, 2, 5), { ok: false, code: "episode-unconfirmed" });
});

test("an index pointing at a subtitle is not played", () => {
  const files = [
    { name: "Show.S02E05.srt", size: 1 },
    { name: "Show.S02E05.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 0, 2, 5), { ok: true, file: files[1] });
});

test("a verified index wins over an earlier matching encode", () => {
  const files = [
    { name: "Show.S02E05.720p.mkv", size: 1 },
    { name: "Show.S02E05.1080p.mkv", size: 2 },
  ];
  assert.deepEqual(pick(files, 1, 2, 5), { ok: true, file: files[1] });
});

test("movie indexes are used as given", () => {
  assert.deepEqual(pick(pack, 1), { ok: true, file: pack[1] });
});

test("an addon index into an absolute-numbered pack still plays", () => {
  const files = [
    { name: "[Group] Anime - 1047.mkv", size: 1 },
    { name: "[Group] Anime - 1048.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 1, 21, 5), { ok: true, file: files[1] });
});

test("a single-video torrent naming no episode still plays", () => {
  const files = [
    { name: "Show.Episode.Title.mkv", size: 9 },
    { name: "sample.txt", size: 1 },
  ];
  assert.deepEqual(pick(files, undefined, 2, 5), { ok: true, file: files[0] });
});

test("a single-video torrent of another episode is refused", () => {
  assert.deepEqual(pick([{ name: "Show.S01E05.mkv", size: 9 }], undefined, 2, 5), {
    ok: false,
    code: "episode-unconfirmed",
  });
});

test("an empty listing reports no video file", () => {
  assert.deepEqual(pick([], undefined, 2, 5), { ok: false, code: "no-video-file" });
});

test("an unconfirmed episode shows its own message instead of the raw code", () => {
  const error = playError("episode-unconfirmed");
  assert.deepEqual(error, { kind: "play", code: "episode-unconfirmed" });
  assert.equal(
    translatePickerError((key) => key, error),
    "Harbor couldn't find this episode's file in this source. Pick another source.",
  );
});

test("a file that cannot be mapped shows its own message instead of the raw code", () => {
  const error = playError("exact-file-unavailable");
  assert.deepEqual(error, { kind: "play", code: "exact-file-unavailable" });
  assert.equal(
    translatePickerError((key) => key, error),
    "Your debrid couldn't serve the selected file from this source. Pick another source.",
  );
});
