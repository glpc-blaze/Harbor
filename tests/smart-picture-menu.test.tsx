import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { SmartPictureMenu } from "@/components/player/transport/smart-picture-menu";
import { smartPicturePlan, SMART_PACKS, type SmartPlanInput } from "@/lib/player/smart-picture";
import { setSmartPictureStatus } from "@/lib/player/smart-picture-status";
import type { Anime4kChoice } from "@/views/player/hooks/use-anime4k";

const dirs = Object.fromEntries(Object.keys(SMART_PACKS).map((id) => [id, `C:/shaders/${id}`]));

const input = (over: Partial<SmartPlanInput>): SmartPlanInput => ({
  anime: true,
  width: 1920,
  height: 1080,
  look: "faithful",
  level: 0,
  sharpen: true,
  lineThinner: true,
  dirs,
  ...over,
});

function menu(over: Partial<SmartPlanInput> | null, mode: Anime4kChoice = "auto") {
  setSmartPictureStatus(over ? smartPicturePlan(input(over)) : null);
  const markup = renderToStaticMarkup(<SmartPictureMenu mode={mode} onMode={() => {}} />);
  setSmartPictureStatus(null);
  const dom = new JSDOM(markup);
  const lines = [...dom.window.document.querySelectorAll("div")]
    .filter((div) => div.children.length === 0)
    .map((div) => div.textContent);
  const buttons = [...dom.window.document.querySelectorAll("button")].map((button) => ({
    label: button.textContent,
    checked: button.querySelector("svg") !== null,
  }));
  dom.window.close();
  return { summary: lines[1], buttons };
}

test("the menu says what Smart picture picked, in the viewer's words", () => {
  assert.equal(menu({}).summary, "Anime · 1080p · Full chain");
  assert.equal(
    menu({ anime: false, width: 1280, height: 720, level: 1 }).summary,
    ["Film or series", "720p", "Lighter upscaler"].join(" · "),
  );
  assert.equal(menu({ width: 720, height: 480, level: 2 }).summary, "Anime · SD · No upscaler");
  assert.equal(
    menu({ width: 2560, height: 1440, level: 3 }).summary,
    "Anime · 1440p · Sharpen only",
  );
  assert.equal(menu({ width: 3840, height: 2160, level: 4 }).summary, "Anime · 4K · Off");
});

test("the menu does not name a chain it does not have", () => {
  assert.equal(menu(null).summary, "Waiting for the video's size");
  assert.equal(menu({ width: 0, height: 0 }).summary, "Waiting for the video's size");
  assert.equal(menu({ width: 7680, height: 4320 }).summary, "8K video: nothing to add");
  assert.equal(menu({ dirs: {} }).summary, "Shader files are missing. Open Settings, Shaders.");
});

test("Auto is marked unless this title is switched off", () => {
  assert.deepEqual(menu({}, "auto").buttons, [
    { label: "Auto", checked: true },
    { label: "Off", checked: false },
  ]);
  assert.deepEqual(menu({}, "off").buttons, [
    { label: "Auto", checked: false },
    { label: "Off", checked: true },
  ]);
  // A mode left from the manual Anime4K menu means nothing here: Smart is on.
  assert.deepEqual(menu({}, "A").buttons, [
    { label: "Auto", checked: true },
    { label: "Off", checked: false },
  ]);
});
