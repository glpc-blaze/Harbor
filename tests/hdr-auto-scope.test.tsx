import assert from "node:assert/strict";
import test from "node:test";
import { useEffect, useState, type ReactNode } from "react";
import { act, renderElement } from "./helpers/picker-dom.tsx";
import type { DisplayHdrTarget } from "../src/lib/player/display-hdr.ts";
import { HDR_MODE_FLAGS } from "../src/lib/player/hdr-mode.ts";
import { useSettings, type Settings } from "../src/lib/settings.tsx";
import { HdrAutoScope } from "../src/views/player/hdr-auto-scope.tsx";

/** The display, as a test turns it. */
function display() {
  let value: boolean | null = null;
  const listeners = new Set<() => void>();
  const targets: DisplayHdrTarget[] = [];
  return {
    targets,
    listeners,
    get: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) value = null;
      };
    },
    setTarget: (target: DisplayHdrTarget) => void targets.push(target),
    turn(next: boolean) {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

type Seen = {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  mounts: number;
};

/** What a part of the app reads from its settings, and how often it was put up anew. */
function reader() {
  const seen: Seen = { settings: null as unknown as Settings, update: () => {}, mounts: 0 };
  let counted: object | null = null;
  function Reader() {
    const { settings, update } = useSettings();
    seen.settings = settings;
    seen.update = update;
    // One count for each time the part is put up, however often it draws.
    const [id] = useState(() => ({}));
    if (counted !== id) {
      counted = id;
      seen.mounts += 1;
    }
    return null;
  }
  return { seen, Reader };
}
/** Saves the settings a test starts from, then puts the page up and stays out of the way. */
function Saved({ flags, children }: { flags: Partial<Settings>; children: ReactNode }) {
  const { settings, update } = useSettings();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    if (Object.entries(flags).every(([key, value]) => settings[key as keyof Settings] === value))
      setReady(true);
    else update(flags);
  }, [ready, flags, settings, update]);
  return ready ? children : null;
}

async function page(flags: Partial<Settings>, windows = true) {
  const screen = display();
  const outside = reader();
  const player = reader();
  const view = await renderElement(
    <Saved flags={flags}>
      <outside.Reader />
      <HdrAutoScope windows={windows} watch={screen}>
        <player.Reader />
      </HdrAutoScope>
    </Saved>,
  );
  await act(() => {});
  return { screen, saved: outside.seen, player: player.seen, unmount: view.unmount };
}

test("without Automatic the player reads the saved settings themselves and the display is left alone", async () => {
  for (const mode of ["sdr", "hdrWindow", "hdrEmbedded"] as const) {
    const p = await page(HDR_MODE_FLAGS[mode]);
    try {
      assert.equal(p.player.mounts, 1, mode);
      assert.equal(p.player.settings, p.saved.settings, mode);
      assert.equal(p.screen.listeners.size, 0, mode);
      assert.deepEqual(p.screen.targets, [], mode);
    } finally {
      await p.unmount();
    }
  }
});

test("Automatic is ignored off Windows", async () => {
  const p = await page(HDR_MODE_FLAGS.auto, false);
  try {
    assert.equal(p.player.mounts, 1);
    assert.equal(p.player.settings, p.saved.settings);
    assert.equal(p.screen.listeners.size, 0);
  } finally {
    await p.unmount();
  }
});

test("a new player waits for the display, then plays true HDR on an HDR display", async () => {
  const p = await page(HDR_MODE_FLAGS.auto);
  try {
    assert.equal(p.player.mounts, 0, "mpv is not started on a guess");
    assert.deepEqual(p.screen.targets, [{ embed: true, monitor: null }]);
    assert.equal(p.screen.listeners.size, 1);
    await act(() => p.screen.turn(true));
    assert.equal(p.player.mounts, 1);
    assert.equal(p.player.settings, p.saved.settings, "exactly the True HDR, embedded settings");
    assert.equal(p.player.settings.playerHdrToSdr, false);
    assert.equal(p.player.settings.playerHdrStage, "auto");
  } finally {
    await p.unmount();
  }
  assert.equal(p.screen.listeners.size, 0);
});

const LINE_FREE_OFF = { playerMpvEmbed: true, playerD3d11Flip: false };
const LINE_FREE_ON = { playerMpvEmbed: true, playerD3d11Flip: true };

test("on an SDR display the player tone-maps, follows the display live and never saves its answer", async () => {
  const p = await page({ ...HDR_MODE_FLAGS.auto, ...LINE_FREE_OFF });
  try {
    await act(() => p.screen.turn(false));
    assert.equal(p.player.mounts, 1);
    assert.equal(p.player.settings.playerHdrToSdr, true);
    assert.equal(p.saved.settings.playerHdrToSdr, false);
    assert.equal(p.saved.settings.playerHdrAuto, true);

    await act(() => p.screen.turn(true));
    assert.equal(p.player.settings.playerHdrToSdr, false);
    await act(() => p.screen.turn(false));
    assert.equal(p.player.settings.playerHdrToSdr, true);
    assert.equal(p.player.mounts, 1, "the player is switched, not started anew");

    // Another setting changed from inside the player is saved without the answer.
    await act(() => p.player.update({ playerRtxHdr: true }));
    assert.equal(p.saved.settings.playerRtxHdr, true);
    assert.equal(p.saved.settings.playerHdrToSdr, false);
    assert.equal(p.player.settings.playerHdrToSdr, true);
  } finally {
    await p.unmount();
  }
});

test("with Line-free video mode a player that started tone-mapped keeps tone mapping, and the next player plays true HDR", async () => {
  const first = await page({ ...HDR_MODE_FLAGS.auto, ...LINE_FREE_ON });
  try {
    await act(() => first.screen.turn(false));
    assert.equal(first.player.settings.playerHdrToSdr, true);
    await act(() => first.screen.turn(true));
    assert.equal(first.player.settings.playerHdrToSdr, true, "mpv cannot show HDR in this run");
    assert.equal(first.player.mounts, 1);
  } finally {
    await first.unmount();
  }
  const next = await page({ ...HDR_MODE_FLAGS.auto, ...LINE_FREE_ON });
  try {
    await act(() => next.screen.turn(true));
    assert.equal(next.player.settings.playerHdrToSdr, false);
    // It started in true HDR, so it can go to tone mapping and back.
    await act(() => next.screen.turn(false));
    assert.equal(next.player.settings.playerHdrToSdr, true);
    await act(() => next.screen.turn(true));
    assert.equal(next.player.settings.playerHdrToSdr, false);
    assert.equal(next.player.mounts, 1);
  } finally {
    await next.unmount();
  }
});

test("the HDR to SDR button's press is a manual choice that leaves Automatic", async () => {
  const p = await page({ ...HDR_MODE_FLAGS.auto, ...LINE_FREE_OFF });
  try {
    await act(() => p.screen.turn(false));
    // What the button does: the opposite of what plays now, and Automatic off.
    await act(() =>
      p.player.update({ playerHdrToSdr: !p.player.settings.playerHdrToSdr, playerHdrAuto: false }),
    );
    assert.equal(p.saved.settings.playerHdrToSdr, false);
    assert.equal(p.saved.settings.playerHdrAuto, false);
    assert.equal(p.player.settings, p.saved.settings);
    assert.equal(p.screen.listeners.size, 0, "the display is no longer watched");
    assert.equal(p.player.mounts, 1);
  } finally {
    await p.unmount();
  }
});

test("choosing Automatic while a player is up neither takes it down nor changes its picture before the display is read", async () => {
  const p = await page({ ...HDR_MODE_FLAGS.hdrEmbedded, ...LINE_FREE_ON });
  try {
    assert.equal(p.player.mounts, 1);
    await act(() => p.saved.update(HDR_MODE_FLAGS.auto));
    assert.equal(p.player.mounts, 1);
    assert.equal(p.player.settings.playerHdrToSdr, false, "true HDR goes on until the read");
    await act(() => p.screen.turn(false));
    assert.equal(p.player.settings.playerHdrToSdr, true);
    await act(() => p.screen.turn(true));
    assert.equal(p.player.settings.playerHdrToSdr, false);
    assert.equal(p.player.mounts, 1);
  } finally {
    await p.unmount();
  }
});

test("a line-free player started under Tonemap to SDR keeps tone mapping when Automatic is chosen on an HDR display", async () => {
  const p = await page({ ...HDR_MODE_FLAGS.sdr, ...LINE_FREE_ON });
  try {
    await act(() => p.saved.update(HDR_MODE_FLAGS.auto));
    assert.equal(p.player.settings.playerHdrToSdr, true);
    await act(() => p.screen.turn(true));
    assert.equal(p.player.settings.playerHdrToSdr, true);
    assert.equal(p.player.mounts, 1);
    // Leaving Automatic for a manual choice is the user's own call, as before.
    await act(() => p.saved.update(HDR_MODE_FLAGS.hdrEmbedded));
    assert.equal(p.player.settings, p.saved.settings);
  } finally {
    await p.unmount();
  }
});

test("a separate mpv window on a chosen display asks about that display", async () => {
  const monitor = {
    id: "m2",
    deviceName: "\\\\.\\DISPLAY2",
    deviceId: "",
    name: "Second",
    isPrimary: false,
    x: 1920,
    y: 0,
    width: 1920,
    height: 1080,
    scaleFactor: 1,
  };
  const p = await page({
    ...HDR_MODE_FLAGS.auto,
    playerMpvEmbed: false,
    playerSeparateDisplay: { mode: "explicit", monitor },
  });
  try {
    assert.equal(p.screen.targets.length, 1);
    assert.equal(p.screen.targets[0].embed, false);
    assert.deepEqual(p.screen.targets[0].monitor, monitor);
  } finally {
    await p.unmount();
  }
});
