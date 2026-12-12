import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = mkdtempSync(join(tmpdir(), "subject-discovery-"));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--rootDir", root, "--outDir", out, join(root, "lib/subjectDiscovery.ts")], { stdio: "inherit" });
const { subjectsFromSchedule, discoverSubjects } = (await import(pathToFileURL(join(out, "lib/subjectDiscovery.js")).href)).default;

const html = `<a href="./avail.classes?i=MAN&amp;t=202730&amp;s=VIET">Vietnamese</a>
<a href='./avail.classes?i=MAN&t=202730&s=ICS'>Information & Computer Sciences</a>
<a href="./avail.classes?i=MAN&t=202730&s=ICS">Duplicate</a>
<a href="./avail.classes?i=HIL&t=202730&s=MATH">Wrong campus</a>
<a href="./avail.classes?i=MAN&t=202710&s=COMG">Wrong term</a>
<a href="https://example.test/uhdad/avail.classes?i=MAN&t=202730&s=BAD">Wrong host</a>`;

test("department discovery reads offered subjects, including VIET, for the requested campus and term", () => {
  assert.deepEqual(subjectsFromSchedule(html, "202730", "MAN"), ["ICS", "VIET"]);
  assert.deepEqual(subjectsFromSchedule(html, "202730", "HIL"), ["MATH"]);
  assert.deepEqual(subjectsFromSchedule(html, "202710", "MAN"), ["COMG"]);
});

test("a complete schedule index does not need the crosslist API", async () => {
  const requests = [];
  const result = await discoverSubjects("202730", "MAN", async (url) => { requests.push(String(url)); return new Response(html); });
  assert.deepEqual(result, { data: ["ICS", "VIET"], complete: true });
  assert.equal(requests.length, 1);
  assert.match(requests[0], /i=MAN&t=202730/);
});

test("an unavailable or unrecognized schedule falls back to explicitly partial crosslist data", async () => {
  for (const schedule of [() => new Response("No department links"), () => new Response(null, { status: 503 })]) {
    const result = await discoverSubjects("202730", "MAN", async (url) => String(url).includes("crosslist") ? Response.json([
      { ssbsectCampCode: "MAN", ssbsectSubjCode: "ICS" },
      { ssbsectCampCode: "HIL", ssbsectSubjCode: "MATH" },
      { ssbsectCampCode: "MAN", ssbsectSubjCode: "" },
    ]) : schedule());
    assert.deepEqual(result, { data: ["ICS"], complete: false });
  }
});

test("empty or invalid department sources fail instead of replacing the cache with an empty list", async () => {
  await assert.rejects(discoverSubjects("202730", "MAN", async (url) => String(url).includes("crosslist") ? Response.json([]) : new Response("Unavailable")), /no recognizable subjects/);
});
