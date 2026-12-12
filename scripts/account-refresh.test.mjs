import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = mkdtempSync(join(tmpdir(), "class-detective-refresh-"));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--outDir", out, resolve(dirname(fileURLToPath(import.meta.url)), "../lib/accountRefresh.ts")], { stdio: "inherit" });
const { subscribeAccountRefresh, notifyAccountChange, notifyFriendCount, FRIEND_COUNT_CHANGED, PLANS_CHANGED, SOCIAL_REFRESH_MS } = (await import(pathToFileURL(join(out, "accountRefresh.js")).href)).default;
const settle = () => new Promise(resolve => setImmediate(resolve));

function browser(t) {
  const window = new EventTarget();
  const document = new EventTarget();
  document.visibilityState = "visible";
  const timers = new Map();
  let now = 10_000;
  let nextId = 0;
  window.setInterval = (callback, interval) => { const id = ++nextId; timers.set(id, { callback, interval }); return id; };
  window.clearInterval = id => timers.delete(id);
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "window", { configurable: true, value: window });
  Object.defineProperty(globalThis, "document", { configurable: true, value: document });
  t.mock.method(Date, "now", () => now);
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow); else delete globalThis.window;
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument); else delete globalThis.document;
  });
  return { window, document, timers, tick(ms) { now += ms; for (const { callback } of timers.values()) callback(); } };
}

test("polls visible pages, skips hidden tabs and cleans up when the page is inactive", async t => {
  const { window, document, timers, tick } = browser(t);
  let calls = 0;
  const unsubscribe = subscribeAccountRefresh(() => { calls++; }, { interval: SOCIAL_REFRESH_MS, events: [PLANS_CHANGED] });
  await settle();
  assert.equal(calls, 1);
  assert.equal([...timers.values()][0].interval, 30_000);
  document.visibilityState = "hidden";
  tick(30_000);
  notifyAccountChange(PLANS_CHANGED);
  await settle();
  assert.equal(calls, 1);
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
  await settle();
  assert.equal(calls, 2);
  tick(30_000);
  await settle();
  assert.equal(calls, 3);
  unsubscribe();
  assert.equal(timers.size, 0);
  notifyAccountChange(PLANS_CHANGED);
  window.dispatchEvent(new Event("focus"));
  await settle();
  assert.equal(calls, 3);
});

test("coalesces change events during an in-flight request instead of overlapping requests", async t => {
  const { tick } = browser(t);
  let calls = 0;
  let finish;
  const unsubscribe = subscribeAccountRefresh(() => {
    calls++;
    if (calls === 1) return new Promise(resolve => { finish = resolve; });
  }, { events: [PLANS_CHANGED], interval: SOCIAL_REFRESH_MS });
  notifyAccountChange(PLANS_CHANGED);
  notifyAccountChange(PLANS_CHANGED);
  tick(30_000);
  assert.equal(calls, 1);
  finish();
  await settle();
  assert.equal(calls, 2);
  unsubscribe();
});

test("account changes update subscribed data without creating a polling timer", async t => {
  const { window, timers } = browser(t);
  let calls = 0;
  const unsubscribe = subscribeAccountRefresh(() => { calls++; }, { events: [PLANS_CHANGED], focus: false });
  await settle();
  assert.equal(timers.size, 0);
  notifyAccountChange(PLANS_CHANGED);
  await settle();
  assert.equal(calls, 2);
  let count;
  window.addEventListener(FRIEND_COUNT_CHANGED, event => { count = event.detail; });
  notifyFriendCount(3);
  assert.equal(count, 3);
  unsubscribe();
});
