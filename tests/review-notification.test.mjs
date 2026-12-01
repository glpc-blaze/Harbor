import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";
const output = ts.transpileModule(
  readFileSync(
    new URL("../src/components/notification-center/review-notification.tsx", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
async function fixture(available = true) {
  const dom = new JSDOM("<div id='root'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const requests = [],
    opened = [],
    replies = [];
  let closed = 0;
  const t = (text) => text;
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/i18n": { useT: () => t },
    "@/lib/social/client": {
      socialGet: async (path) => {
        requests.push(path);
        return {
          id: "r",
          contentId: "tt123",
          contentType: "movie",
          title: "فيلم English 😭",
          review: "Secret ending",
          spoiler: true,
        };
      },
    },
    "@/lib/view": {
      useView: () => ({
        openMeta: (meta) => opened.push(meta),
        openManga: (id) => opened.push(id),
      }),
    },
    "@/lib/social/profile-media-meta": {
      profileMediaMeta: (id, type, hint) => ({ id, type, ...hint }),
    },
    "@/components/ratings/review-comments": {
      ReviewComments: (props) => {
        replies.push(props);
        return React.createElement("div", null, "Comment thread");
      },
    },
  };
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, api);
  const root = createRoot(document.getElementById("root"));
  await React.act(async () =>
    root.render(
      React.createElement(api.ReviewNotificationDetail, {
        notif: {
          kind: "review_comment",
          data: {
            available,
            reviewId: "r",
            commentId: "c",
            titleName: "فيلم English 😭",
            commentPreview: available ? "😭😭😭" : undefined,
            actor: { handle: "friend", name: "Friend" },
          },
        },
        onOpenProfile: () => {},
        onNavigate: () => closed++,
      }),
    ),
  );
  return {
    requests,
    opened,
    replies,
    get closed() {
      return closed;
    },
    async click(text) {
      const button = [...document.querySelectorAll("button")].find((b) => b.textContent === text);
      assert.ok(button, text);
      await React.act(() => button.click());
    },
    async close() {
      await React.act(() => root.unmount());
      dom.window.close();
    },
  };
}
test("review alerts show their title and comment, reply to the original comment, and hide spoilers", async () => {
  const f = await fixture();
  try {
    assert.match(document.body.textContent, /فيلم English 😭/);
    assert.match(document.body.textContent, /😭😭😭/);
    await f.click("View review and reply");
    assert.equal(f.replies.at(-1).initialReplyTo, "c");
    assert.doesNotMatch(document.body.textContent, /Secret ending/);
    await f.click("Show spoiler");
    assert.match(document.body.textContent, /Secret ending/);
    await f.click("فيلم English 😭");
    assert.equal(f.opened[0].id, "tt123");
    assert.equal(f.closed, 1);
  } finally {
    await f.close();
  }
});
test("unavailable review alerts do not fetch or expose a reply action", async () => {
  const f = await fixture(false);
  try {
    assert.equal(f.requests.length, 0);
    assert.match(document.body.textContent, /no longer available/);
    assert.doesNotMatch(document.body.textContent, /View review and reply/);
  } finally {
    await f.close();
  }
});
