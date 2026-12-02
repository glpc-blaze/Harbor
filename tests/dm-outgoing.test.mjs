import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const output = ts.transpileModule(
  readFileSync(new URL("../src/lib/social/dm-store.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
function fixture() {
  let generation = 0;
  const subscribers = new Set();
  const requests = [];
  const dependencies = {
    react: {},
    "@/lib/theme-auth": {
      currentAuthor: () => ({ id: `user-${generation}`, handle: "me" }),
      captureSessionScope: () => {
        const captured = generation;
        return () => captured === generation;
      },
      subscribeAuthor: (listener) => subscribers.add(listener),
    },
    "./dm": {
      listDmConversations: async () => ({
        conversations: [],
        unread: 0,
        capabilities: { idempotentSend: true },
      }),
      sendDmMessage: (conversationId, body, share, options) =>
        new Promise((resolve, reject) =>
          requests.push({ conversationId, body, share, options, resolve, reject }),
        ),
    },
  };
  const store = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in dependencies, name);
    return dependencies[name];
  }, store);
  const saved = (request, id) => ({
    id,
    conversationId: request.conversationId,
    body: request.body,
    clientId: request.options.clientId,
    mine: true,
    at: new Date().toISOString(),
    sender: null,
    reactions: [],
  });
  return {
    store,
    requests,
    saved,
    switchAccount() {
      generation++;
      for (const subscriber of subscribers) subscriber();
    },
  };
}

test("outgoing bubbles appear immediately and sends are serial per conversation", async () => {
  const f = fixture();
  const one = f.store.sendDmMessage("thread", "one");
  const two = f.store.sendDmMessage("thread", "two");
  assert.deepEqual(
    f.store.getDmState().outbox.map((message) => message.delivery),
    ["sending", "queued"],
  );
  assert.equal(f.requests.length, 1);
  f.requests[0].resolve(f.saved(f.requests[0], "first"));
  await one;
  await flush();
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[1].body, "two");
  f.requests[1].resolve(f.saved(f.requests[1], "second"));
  await two;
});

test("an image remains queued behind earlier text and releases its preview after acknowledgement", async () => {
  const f = fixture();
  const file = new File(["image fixture"], "picture.png", { type: "image/png" });
  const preview = URL.createObjectURL(file);
  const first = f.store.sendDmMessage("thread", "first");
  const image = f.store.sendDmMessage("thread", "", undefined, undefined, { file, preview });
  assert.equal(f.requests.length, 1);
  assert.equal(f.store.getDmState().outbox[1].image.url, preview);
  assert.equal((await fetch(preview)).status, 200);
  f.requests[0].resolve(f.saved(f.requests[0], "first"));
  await first;
  await flush();
  assert.equal(f.requests[1].options.image, file);
  f.requests[1].resolve({
    ...f.saved(f.requests[1], "image"),
    image: { url: "/private-image", width: 64, height: 32 },
  });
  await image;
  await assert.rejects(fetch(preview));
});

test("uncertain delivery holds later sends and retries reuse the original key", async () => {
  const f = fixture();
  await f.store.refreshDm();
  const one = f.store.sendDmMessage("thread", "one").catch((error) => error);
  const two = f.store.sendDmMessage("thread", "two");
  f.requests[0].reject(new Error("Connection lost"));
  await one;
  await flush();
  assert.equal(f.requests.length, 1);
  assert.equal(f.store.getDmState().outbox[0].delivery, "uncertain");
  const retry = f.store.retryDmMessage(f.requests[0].options.clientId);
  assert.equal(f.requests[1].options.clientId, f.requests[0].options.clientId);
  f.requests[1].resolve(f.saved(f.requests[1], "first"));
  await retry;
  await flush();
  assert.equal(f.requests[2].body, "two");
  f.requests[2].resolve(f.saved(f.requests[2], "second"));
  await two;
});

test("an account change cancels unsent work and a late acknowledgement cannot expose old messages", async () => {
  const f = fixture();
  const one = f.store.sendDmMessage("thread", "private").catch((error) => error);
  const two = f.store.sendDmMessage("thread", "also private").catch((error) => error);
  f.switchAccount();
  await one;
  await two;
  assert.deepEqual(f.store.getDmState().outbox, []);
  f.requests[0].resolve(f.saved(f.requests[0], "late"));
  await flush();
  assert.equal(f.requests.length, 1);
  assert.deepEqual(f.store.getDmState().outbox, []);
});

test("a definitive rejection lets the next message proceed", async () => {
  const f = fixture();
  const one = f.store.sendDmMessage("thread", "one").catch((error) => error);
  const two = f.store.sendDmMessage("thread", "two");
  f.requests[0].reject(Object.assign(new Error("Rejected"), { status: 422 }));
  await one;
  await flush();
  assert.equal(f.requests[1].body, "two");
  f.requests[1].resolve(f.saved(f.requests[1], "second"));
  await two;
});

test("older servers acknowledge sent bubbles by server ID without clientId", async () => {
  const f = fixture();
  const sent = f.store.sendDmMessage("thread", "one");
  const saved = f.saved(f.requests[0], "server-id");
  delete saved.clientId;
  f.requests[0].resolve(saved);
  await sent;
  assert.equal(f.store.getDmState().outbox.length, 1);
  f.store.acknowledgeDmMessages([saved]);
  assert.deepEqual(f.store.getDmState().outbox, []);
});

test("server clock skew cannot move an acknowledged send behind the next queued bubble", async () => {
  const f = fixture();
  const one = f.store.sendDmMessage("thread", "one");
  const two = f.store.sendDmMessage("thread", "two");
  const saved = f.saved(f.requests[0], "first");
  saved.at = new Date(Date.now() + 60000).toISOString();
  f.requests[0].resolve(saved);
  await one;
  await flush();
  const [first, second] = f.store.getDmState().outbox;
  assert.ok(Date.parse(second.at) > Date.parse(first.at));
  f.requests[1].resolve(f.saved(f.requests[1], "second"));
  await two;
});

test("switching accounts releases the old sender without letting its late response unlock the new sender", async () => {
  const f = fixture();
  const old = f.store.sendDmMessage("thread", "old account").catch((error) => error);
  f.switchAccount();
  await old;
  const first = f.store.sendDmMessage("thread", "new account first");
  const second = f.store.sendDmMessage("thread", "new account second");
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[1].body, "new account first");
  f.requests[0].resolve(f.saved(f.requests[0], "old-response"));
  await flush();
  assert.equal(f.requests.length, 2);
  assert.ok(f.store.getDmState().outbox.every((message) => message.body.startsWith("new account")));
  f.requests[1].resolve(f.saved(f.requests[1], "new-first"));
  await first;
  await flush();
  assert.equal(f.requests[2].body, "new account second");
  f.requests[2].resolve(f.saved(f.requests[2], "new-second"));
  await second;
});
