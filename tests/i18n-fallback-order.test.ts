// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import ar from "../src/lib/i18n/locales/ar.ts";
import uiFallback from "../src/lib/i18n/locales/ui-fallback.ts";

const ROOT = new URL("../", import.meta.url);
const AR_SOURCE = readFileSync(new URL("src/lib/i18n/locales/ar.ts", ROOT), "utf8");

// Every `ar/<topic>` module spread into the catalog, by its import name.
function topicImports(): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of AR_SOURCE.matchAll(/^import (\w+) from "\.\/(ar\/[^"]+)";/gm))
    map.set(m[1], m[2]);
  return map;
}

test("Arabic topic translations are not overwritten by the English ui-fallback", async () => {
  const overwritten: string[] = [];
  for (const [name, path] of topicImports()) {
    if (!new RegExp(`^\\s*\\.\\.\\.${name},`, "m").test(AR_SOURCE)) continue;
    const mod = (await import(new URL(`src/lib/i18n/locales/${path}.ts`, ROOT).href))
      .default as Record<string, string>;
    for (const [key, value] of Object.entries(mod)) {
      if (key in uiFallback && ar[key] !== value && ar[key] === uiFallback[key]) {
        overwritten.push(`${path}: ${key}`);
      }
    }
  }
  assert.deepEqual(
    overwritten.slice(0, 10),
    [],
    `${overwritten.length} Arabic strings show in English`,
  );
});
