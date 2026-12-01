import assert from "node:assert/strict";
import test from "node:test";
import {
  looksLikeSpam,
  validateComment,
  COMMENT_COOLDOWN_MS,
} from "../src/views/profile/text-safety.ts";

test("emoji reactions are valid comments, including joined, modified and flag emoji", () => {
  for (const body of ["😭", "😭😭😭", "❤️", "👩🏽‍💻", "👨‍👩‍👧‍👦", "🇸🇦", "1️⃣", "جميل 😭😭😭", "Love it ❤️"]) {
    assert.equal(looksLikeSpam(body), false, body);
    assert.equal(validateComment(body, 0, COMMENT_COOLDOWN_MS), null, body);
  }
});

test("emoji support preserves URL, length, cooldown and non-emoji spam checks", () => {
  assert.equal(validateComment("😭", 1, COMMENT_COOLDOWN_MS), "cooldown");
  assert.equal(validateComment("😭".repeat(141), 0, COMMENT_COOLDOWN_MS), "too-long");
  assert.equal(validateComment("😭 https://example.com", 0, COMMENT_COOLDOWN_MS), "url");
  for (const body of ["!!!", "aaaaaaaaaaaa", "THIS IS ALL SHOUTING TEXT"])
    assert.equal(looksLikeSpam(body), true, body);
  assert.equal(validateComment("  ", 0, COMMENT_COOLDOWN_MS), "empty");
});
