import assert from "node:assert/strict";
import test from "node:test";
import {
  centeredScrollOffset,
  readingFraction,
  resolveReaderResume,
  viewportReadingPosition,
} from "../src/lib/manga/reading-position.ts";

test("source-page anchor stays at the viewport center across different screen sizes", () => {
  const fraction = readingFraction(400, -200, 1500);
  assert.equal(fraction, 0.4);
  const mobile = centeredScrollOffset(0, 0, 800, 2000, 2400, fraction, 0, 6000);
  assert.equal(mobile, 2560);
  assert.equal(readingFraction(400, 2000 - mobile, 2400), fraction);
});

test("reading anchors clamp to valid vertical, horizontal and RTL scroll extents", () => {
  assert.equal(centeredScrollOffset(0, 0, 800, 0, 100, 0, 0, 1000), 0);
  assert.equal(centeredScrollOffset(0, 0, 800, 2000, 1000, 1, 0, 900), 900);
  assert.equal(centeredScrollOffset(-100, 0, 400, -500, 200, 0.5, -600, 0), -600);
  assert.equal(readingFraction(200, 400, 100), 0);
  assert.equal(readingFraction(1000, 400, 100), 1);
});

test("scroll extents produce portable boundary anchors, including RTL and footer space", () => {
  const rect = (left: number, top: number, width: number, height: number) => ({
    left,
    top,
    width,
    height,
  });
  const root = {
    scrollTop: 0,
    scrollLeft: 0,
    scrollWidth: 2400,
    clientWidth: 400,
    scrollHeight: 3400,
    clientHeight: 800,
    getBoundingClientRect: () => rect(0, 0, 400, 800),
  };
  const pages = [
    { getBoundingClientRect: () => rect(0, 100, 400, 1000) },
    { getBoundingClientRect: () => rect(0, 1100, 400, 1000) },
  ];
  const pos = (horizontal: boolean, rtl = false) =>
    viewportReadingPosition(
      root as unknown as HTMLElement,
      pages as unknown as HTMLElement[],
      horizontal,
      rtl,
    );
  assert.deepEqual(pos(false), { page: 0, fraction: 0 });
  root.scrollTop = 2600;
  assert.deepEqual(pos(false), { page: 1, fraction: 1 });
  assert.deepEqual(pos(true, true), { page: 0, fraction: 1 });
  root.scrollLeft = -2000;
  assert.deepEqual(pos(true, true), { page: 1, fraction: 0 });
  root.scrollLeft = 2000;
  assert.deepEqual(pos(true, false), { page: 1, fraction: 1 });
});

test("explicit rereading wins over local and server progress; exact local anchor survives", () => {
  assert.deepEqual(resolveReaderResume(20, { page: 0 }, { page: 8, fraction: 0.63 }, 18), {
    page: 0,
    fraction: undefined,
    scroll: undefined,
  });
  assert.deepEqual(resolveReaderResume(20, undefined, { page: 4, fraction: 0.63 }, 18), {
    page: 4,
    fraction: 0.63,
    scroll: undefined,
  });
  assert.equal(resolveReaderResume(20, undefined, undefined, 18).page, 18);
  assert.deepEqual(resolveReaderResume(5, { page: 14, fraction: 0.3 }, undefined, undefined), {
    page: 4,
    fraction: undefined,
    scroll: undefined,
  });
});
