import assert from "node:assert/strict";
import test from "node:test";
import { doublePageStyle, pageStyle } from "../src/views/manga/manga-reader/reader-prefs.ts";

test("double page width fit uses the same per-page cap as a single page", () => {
  assert.equal(pageStyle("width", 1).maxWidth, "880px");
  assert.equal(
    doublePageStyle("width", 1, 8).width,
    "min(880px, max(1px, calc((100vw - 48px) / 2)))",
  );
  assert.equal(
    doublePageStyle("width", 1.5, 24).width,
    "min(1320px, max(1px, calc((100vw - 64px) / 2)))",
  );
});

test("double page sizing reserves the configured gutter in every fit mode", () => {
  for (const fit of ["height", "original"] as const) {
    assert.equal(doublePageStyle(fit, 1, 24).maxWidth, "max(1px, calc((100vw - 64px) / 2))");
  }
});
