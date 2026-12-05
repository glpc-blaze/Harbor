// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";

const at = (p: string) => new URL(`../${p}`, import.meta.url);
const read = (p: string) => readFileSync(at(p), "utf8");

test("jump marks flash, pin and notify listeners", async () => {
  const marks = await import("../src/lib/player/jump-marks.ts");
  let calls = 0;
  const off = marks.subscribeJumpMarks(() => calls++);
  marks.setJumpMarksPinned(true);
  assert.equal(marks.jumpMarksVisible(), true);
  marks.setJumpMarksPinned(true);
  assert.equal(calls, 1, "an unchanged state does not notify");
  marks.setJumpMarksPinned(false);
  marks.flashJumpMarks(20);
  assert.equal(marks.jumpMarksVisible(), true);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(marks.jumpMarksVisible(), false);
  off();
});

test("the jump key flashes the marks and the seek bar and chrome follow them", () => {
  assert.match(
    read("src/views/player/hooks/use-keyboard-shortcuts.ts"),
    /if \(digit != null\) \{\s*e\.preventDefault\(\);\s*flashJumpMarks\(\);/,
  );
  assert.match(read("src/components/player/transport/seek-bar.tsx"), /useJumpMarksVisible\(\)/);
  assert.match(read("src/views/player/hooks/use-chrome-visibility.ts"), /subscribeJumpMarks\(/);
});

test("the 0-9 frames are pinned in the thumbnail queue when the source opens, not on hover", () => {
  const hook = read("src/views/player/hooks/use-trickplay.ts");
  assert.match(hook, /trickplayPin\(jumpTargets\(dur\)\)/);
  assert.match(read("src/views/player.tsx"), /pinJumpTargets: jumpDigitsShown/);
  assert.match(read("src/lib/trickplay.ts"), /invoke\("thumbs_pin", \{ session, times \}\)/);
  assert.match(read("src-tauri/src/thumbs.rs"), /pub async fn thumbs_pin/);
  assert.match(read("src-tauri/src/lib.rs"), /thumbs::thumbs_pin,/);
  assert.doesNotMatch(read("src/components/player/transport/extra-controls.tsx"), /trickplayGet\(/);
});
