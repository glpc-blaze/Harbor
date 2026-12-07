import assert from "node:assert/strict";
import test from "node:test";
import {
  UpscaleQueue,
  type UpscaleQueueState,
  type UpscaleJobInput,
} from "../src/lib/manga/upscale/queue-core";
const input = (chapterId: string): UpscaleJobInput => ({
  mangaId: "m",
  chapterId,
  quality: "fast",
  autoDownload: false,
  offlineOnly: true,
});
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
async function until(check: () => boolean) {
  for (let i = 0; i < 1000; i++) {
    if (check()) return;
    await tick();
  }
  throw Error("queue did not settle");
}

test("bulk queue is FIFO, deduplicated, persistent and never runs concurrent chapters", async () => {
  let saved: UpscaleQueueState | undefined;
  const order: string[] = [];
  let active = 0;
  const q = new UpscaleQueue(
    (s) => {
      saved = JSON.parse(JSON.stringify(s));
      return true;
    },
    async (job, valid, progress) => {
      assert.equal(++active, 1);
      order.push(job.chapterId);
      progress(1, 2);
      await tick();
      assert(valid());
      progress(2, 2);
      active--;
    },
  );
  for (let i = 0; i < 200; i++) q.enqueue(input(String(i)));
  q.enqueue(input("1"));
  assert.equal(saved!.jobs.length, 200);
  q.start();
  await until(() => q.snapshot().jobs.every((j) => j.status === "done"));
  assert.deepEqual(
    order,
    Array.from({ length: 200 }, (_, i) => String(i)),
  );
  assert.equal(saved!.jobs.at(-1)?.done, 2);
});

test("restarts recover running jobs and preserve paused jobs and global pause", async () => {
  const a = new UpscaleQueue(
    () => true,
    async () => {},
  );
  const id = a.enqueue(input("1"));
  a.enqueue(input("2"));
  a.pauseAll(true);
  a.pause(a.snapshot().jobs[1].id);
  const restored = JSON.parse(JSON.stringify(a.snapshot()));
  restored.jobs[0].status = "running";
  restored.jobs[0].done = 3;
  restored.jobs[0].total = 4;
  const order: string[] = [];
  const b = new UpscaleQueue(
    () => true,
    async (j, _valid, progress) => {
      order.push(j.chapterId);
      progress(4, 4);
    },
    restored,
  );
  b.start();
  await tick();
  assert.deepEqual(order, []);
  assert.equal(b.snapshot().jobs[0].status, "queued");
  b.pauseAll(false);
  await until(() => b.snapshot().jobs[0].status === "done");
  assert.deepEqual(order, ["1"]);
  assert.equal(b.snapshot().jobs[1].status, "paused");
  assert.equal(b.snapshot().jobs[0].id, id);
  b.resume(b.snapshot().jobs[1].id);
  await until(() => b.snapshot().jobs.every((j) => j.status === "done"));
  assert.deepEqual(order, ["1", "2"]);
});

test("quick pause/resume interrupts the old run; cancel never resurrects removed jobs", async () => {
  const releases: (() => void)[] = [];
  const checks: (() => boolean)[] = [];
  const q = new UpscaleQueue(
    () => true,
    async (_j, valid, progress) => {
      checks.push(valid);
      await new Promise<void>((r) => releases.push(r));
      if (valid()) progress(1, 1);
    },
  );
  const id = q.enqueue(input("a"));
  q.start();
  await until(() => checks.length === 1);
  q.pauseAll(true);
  q.pauseAll(false);
  assert(!checks[0]());
  releases[0]();
  await until(() => checks.length === 2);
  assert(checks[1]());
  q.remove(id);
  assert(!checks[1]());
  releases[1]();
  await tick();
  assert.equal(q.snapshot().jobs.length, 0);
});

test("failed jobs do not block other chapters and can be retried", async () => {
  let fail = true;
  const q = new UpscaleQueue(
    () => true,
    async (j, _valid, p) => {
      if (j.chapterId === "a" && fail) throw Error("Install the manga upscale model first");
      p(1, 1);
    },
  );
  const id = q.enqueue(input("a"));
  q.enqueue(input("b"));
  q.start();
  await until(() => q.snapshot().jobs[1].status === "done");
  assert.equal(q.snapshot().jobs[0].status, "failed");
  fail = false;
  q.resume(id);
  await until(() => q.snapshot().jobs[0].status === "done");
  q.clearCompleted();
  assert.equal(q.snapshot().jobs.length, 0);
});

test("storage failures do not report successful enqueue and can recover progress", async () => {
  let writable = false;
  let ran = 0;
  const q = new UpscaleQueue(
    () => writable,
    async () => {
      ran++;
    },
  );
  assert.throws(() => q.enqueue(input("a")), /Could not save/);
  assert(q.snapshot().storageError);
  assert.equal(q.snapshot().jobs.length, 0);
  writable = true;
  q.retryStorage();
  q.enqueue(input("a"));
  q.start();
  await until(() => q.snapshot().jobs[0].status === "done");
  assert.equal(ran, 1);
});
