import assert from "node:assert/strict";
import test from "node:test";
import { emptySnapshot } from "../src/lib/player/bridge.ts";
import { hookHarness } from "./helpers/hook-harness.ts";

function switcherHarness() {
  const resolved: any[] = [];
  const saved: any[][] = [];
  const resumeReads: any[][] = [];
  const loads: any[] = [];
  const bridge = {
    load: async (args: any) => {
      loads.push(args);
    },
    play: async () => {},
  };
  const debrids: any[] = [];
  const harness = hookHarness(
    "src/views/player/hooks/use-stream-switcher.ts",
    "useStreamSwitcher",
    {
      "@/lib/player/playback-clock": {
        getPlaybackPosition: () => 0,
        usePlaybackFlag: () => false,
      },
      "@/lib/player/live-src": { isLivePlaybackSrc: () => false },
      "@/lib/picker-cache": { pinPickerCache() {}, unpinPickerCache() {} },
      "@/lib/resume": {
        readResumeMs: (...args: any[]) => {
          resumeReads.push(args);
          return 0;
        },
      },
      "@/lib/dead-streams": { SHORT_PLAYBACK_SEC: 180 },
      "@/lib/playback-history": {
        savePlayback: (...args: any[]) => saved.push(args),
      },
      "@/lib/streams/resolve": {
        resolveStream: async (...args: any[]) => {
          resolved.push(args[5]);
          return { ok: true, via: "debrid", data: { url: "https://cdn.test/next.mkv" } };
        },
      },
      "@/lib/stream-proxy": {
        registerStreamProxy: async () => ({ url: "", sessionId: "" }),
        unregisterStreamProxy: async () => {},
      },
      "@/lib/player/startup-profile": { playbackStartupProfile: () => undefined },
      "@/lib/streams/playback-redirect": {
        resolvePlaybackRedirect: async ({ url }: { url: string }) => url,
      },
    },
    { window: { setTimeout: () => 0, clearTimeout() {} } },
  );
  const params = (season: number, episode: number) => ({
    bridgeRef: { current: bridge },
    src: {
      url: `https://media.test/s${season}e${episode}.mkv`,
      meta: { id: "tt100", type: "series", name: "Show" },
      episode: { season, episode },
      subtitles: [],
    },
    snap: { ...emptySnapshot, status: "playing" },
    debrids,
  });
  return { harness, params, resolved, saved, resumeReads, loads };
}

test("a stream switch after an in-place episode change resolves and saves the current episode", async () => {
  const h = switcherHarness();
  h.harness.render(h.params(1, 1));
  const api = h.harness.render(h.params(1, 2));
  await api.onSwitchStream({ addonId: "addon", infoHash: "abc", title: "Show S01E02" });
  assert.equal(h.loads.length, 1);
  assert.deepEqual(h.resolved.at(-1), { season: 1, episode: 2 });
  assert.deepEqual(h.resumeReads.at(-1)?.slice(1), [1, 2]);
  assert.deepEqual(h.saved.at(-1)?.slice(2), [1, 2]);
});
