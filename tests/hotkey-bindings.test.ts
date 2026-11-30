// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  HOTKEYS,
  effectiveBinding,
  eventToBinding,
  eventToUnshiftedBinding,
  findHotkeyMatch,
  sharesKeys,
} from "../src/lib/hotkeys.ts";

function key(k: string, init: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key: k,
    code: "",
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    target: null,
    ...init,
  } as KeyboardEvent;
}

test("Shift is part of a letter binding and Caps Lock is not", () => {
  assert.equal(eventToBinding(key("k")), "k");
  assert.equal(eventToBinding(key("K", { shiftKey: true })), "shift+k");
  assert.equal(eventToBinding(key("K")), "k", "Caps Lock alone gives an uppercase key");
  assert.equal(eventToBinding(key("S", { ctrlKey: true, shiftKey: true })), "ctrl+shift+s");
  assert.equal(eventToUnshiftedBinding(key("Z", { shiftKey: true })), "z");
});

test("a letter and its Shift form reach different actions", () => {
  assert.equal(findHotkeyMatch(key("s"), {}, "Player"), "playerSubtitleCycle");
  assert.equal(
    findHotkeyMatch(key("S", { shiftKey: true }), {}, "Player"),
    "playerSubtitleCycleBack",
  );
  assert.equal(findHotkeyMatch(key("i"), {}, "Player"), "playerStats");
  assert.equal(findHotkeyMatch(key("I", { shiftKey: true }), {}, "Player"), "playerLoopStart");
  assert.equal(findHotkeyMatch(key("O", { shiftKey: true }), {}, "Player"), "playerLoopEnd");
  assert.equal(findHotkeyMatch(key("L", { shiftKey: true }), {}, "Player"), "playerLoopClear");
});

test("a Shift letter default also matches on a non-Latin layout", () => {
  const russianShiftS = key("Ы", { code: "KeyS", shiftKey: true });
  assert.equal(findHotkeyMatch(russianShiftS, {}, "Player"), "playerSubtitleCycleBack");
});

test("a key the user gave another action is not also claimed by a default", () => {
  const overrides = { playerScreenshot: "shift+s" };
  assert.equal(effectiveBinding("playerScreenshot", overrides), "shift+s");
  assert.equal(effectiveBinding("playerSubtitleCycleBack", overrides), "");
  assert.equal(effectiveBinding("playerSubtitleCycleBack", {}), "shift+s");
  assert.equal(
    findHotkeyMatch(key("S", { shiftKey: true }), overrides, "Player"),
    "playerScreenshot",
  );
  assert.equal(effectiveBinding("mangaMatch", { playerSubtitleCycleAlt: "x" }), "c");
});

test("the new Shift defaults collide with no live default", () => {
  const added = ["playerSubtitleCycleBack", "playerLoopStart", "playerLoopEnd", "playerLoopClear"];
  for (const id of added) {
    const def = HOTKEYS.find((h) => h.id === id);
    assert.ok(def, id);
    const clashes = HOTKEYS.filter(
      (h) =>
        h.id !== id && h.defaultBinding === def.defaultBinding && sharesKeys(h.scope, def.scope),
    );
    assert.deepEqual(clashes, [], id);
  }
});
