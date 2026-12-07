import assert from "node:assert/strict";
import test from "node:test";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import uiFallback from "../src/lib/i18n/locales/ui-fallback.ts";

type Catalog = Record<string, string>;

const LANGS = LANGUAGES.map(({ code }) => code).filter((code) => code !== "en");

const own = async (lang: string) =>
  (await import(`../src/lib/i18n/locales/${lang}/smart-picture.ts`)).default as Catalog;
const whole = async (lang: string) =>
  (await import(`../src/lib/i18n/locales/${lang}.ts`)).default as Catalog;

const TEXTS = Object.keys(await own("de"));

test("the texts of Smart picture are the ones that wait in English", () => {
  assert.equal(TEXTS.length, 39);
  for (const text of TEXTS) assert.equal(uiFallback[text], text, text);
});

test("every language says each text of Smart picture, and its catalog shows it", async () => {
  for (const lang of LANGS) {
    const said = await own(lang);
    const catalog = await whole(lang);
    assert.deepEqual(Object.keys(said), TEXTS, `${lang}: other texts than German`);
    for (const [text, value] of Object.entries(said)) {
      assert.ok(value.trim(), `${lang}: ${text} is empty`);
      assert.equal(catalog[text], value, `${lang}: ${text} is written over`);
    }
  }
});
