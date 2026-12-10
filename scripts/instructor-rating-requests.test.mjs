import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = mkdtempSync(join(tmpdir(), "instructor-ratings-"));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--rootDir", root, "--outDir", out, join(root, "lib/instructorRatingRequests.ts")], { stdio: "inherit" });
const { fetchInstructorRatings } = (await import(pathToFileURL(join(out, "lib/instructorRatingRequests.js")).href)).default;

const mockResponse = (body) => Response.json({ ratings: body.instructors.map((name) => ({ name, rating: 4.5, numRatings: 10, profileUrl: "https://www.ratemyprofessors.com/professor/123" })) });

test("concurrent identical instructor sets share a request regardless of name order", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (_url, options) => mockResponse(JSON.parse(options.body)));
  const requests = Array.from({ length: 16 }, (_, i) => fetchInstructorRatings("MAN", i % 2 ? ["B", " A "] : ["A", "B", "A"]));
  assert.ok(requests.every((request) => request === requests[0]));
  const results = await Promise.all(requests);
  assert.deepEqual(results[0].map((r) => r.name), ["A", "B"]);
  assert.equal(fetch.mock.callCount(), 1);
  await fetchInstructorRatings("MAN", ["A", "B"]);
  assert.equal(fetch.mock.callCount(), 2, "completed requests are not kept indefinitely");
});

test("campus-specific lookups are independent and empty names do not fetch", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (_url, options) => mockResponse(JSON.parse(options.body)));
  await Promise.all([fetchInstructorRatings("MAN", ["A"]), fetchInstructorRatings("HIL", ["A"])]);
  assert.deepEqual(await fetchInstructorRatings("MAN", [" "]), []);
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(fetch.mock.calls.map((c) => JSON.parse(c.arguments[1].body).campusCode), ["MAN", "HIL"]);
});

test("failed shared requests are released and can be retried", async (t) => {
  let fail = true;
  const fetch = t.mock.method(globalThis, "fetch", async (_url, options) => fail ? new Response(null, { status: 502 }) : mockResponse(JSON.parse(options.body)));
  const results = await Promise.allSettled([fetchInstructorRatings("MAN", ["A"]), fetchInstructorRatings("MAN", ["A"])]);
  assert.ok(results.every((result) => result.status === "rejected"));
  assert.equal(fetch.mock.callCount(), 1);
  fail = false;
  assert.equal((await fetchInstructorRatings("MAN", ["A"]))[0].rating, 4.5);
  assert.equal(fetch.mock.callCount(), 2);
});

test("large instructor lists respect the API batch limit", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (_url, options) => mockResponse(JSON.parse(options.body)));
  const names = Array.from({ length: 41 }, (_, i) => `Instructor ${i}`);
  assert.equal((await fetchInstructorRatings("MAN", names)).length, 41);
  assert.deepEqual(fetch.mock.calls.map((c) => JSON.parse(c.arguments[1].body).instructors.length), [20, 20, 1]);
});
