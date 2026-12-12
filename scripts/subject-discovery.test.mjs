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
const { subjectsFromIndex, discoverSubjects } = (await import(pathToFileURL(join(out, "lib/subjectDiscovery.js")).href)).default;

const row = (stvsubjCode, ssbsectCampCode, stvtermCode, stvsubjDesc = stvsubjCode, countStvtermCode = 1) => ({ stvsubjCode, ssbsectCampCode, stvtermCode, stvsubjDesc, stvtermDesc: "Example term", countStvtermCode });
const index = [
  row("VIET", "MAN", "202730", "Vietnamese", 4),
  row("ICS", "MAN", "202730", "Information& Computer Sciences", 54),
  row("ICS", "MAN", "202730"),
  row("MATH", "HIL", "202730"),
  row("COMG", "MAN", "202710"),
  row("NURS", "MAN", "202733"),
];

test("subject index filters by exact campus and term, sorts and deduplicates departments", () => {
  assert.deepEqual(subjectsFromIndex(index, "202730", "MAN"), ["ICS", "VIET"]);
  assert.deepEqual(subjectsFromIndex(index, "202730", "HIL"), ["MATH"]);
  assert.deepEqual(subjectsFromIndex(index, "202710", "MAN"), ["COMG"]);
  assert.deepEqual(subjectsFromIndex(index, "202733", "MAN"), ["NURS"]);
  assert.deepEqual(subjectsFromIndex(index, "202830", "MAN"), []);
});

test("a complete official subject index does not need the crosslist API", async () => {
  const requests = [];
  const result = await discoverSubjects("202730", "MAN", async (url) => { requests.push(String(url)); return Response.json(index); });
  assert.deepEqual(result, { data: ["ICS", "VIET"], complete: true });
  assert.deepEqual(requests, ["https://www.sis.hawaii.edu:9350/crseavail/api/subjects"]);
});

test("an unavailable, malformed or unmatched subject index falls back to partial crosslist data", async () => {
  for (const response of [() => new Response("Not JSON"), () => new Response(null, { status: 503 }), () => Response.json([row("MATH", "HIL", "202730")]), () => Response.json([...index, { error: "Unexpected record" }]), () => Response.json({ error: "Unavailable" })]) {
    const result = await discoverSubjects("202730", "MAN", async (url) => String(url).includes("crosslist") ? Response.json([
      { ssbsectCampCode: "MAN", ssbsectSubjCode: "ICS" },
      { ssbsectCampCode: "HIL", ssbsectSubjCode: "MATH" },
      { ssbsectCampCode: "MAN", ssbsectSubjCode: "" },
    ]) : response());
    assert.deepEqual(result, { data: ["ICS"], complete: false });
  }
});

test("malformed subject records are not marked complete", () => {
  assert.throws(() => subjectsFromIndex([...index, row("!", "MAN", "202730")], "202730", "MAN"), /Unexpected subject index record/);
  assert.throws(() => subjectsFromIndex([...index, null], "202730", "MAN"), /Unexpected subject index record/);
});

test("empty or invalid department sources fail instead of replacing the cache with an empty list", async () => {
  await assert.rejects(discoverSubjects("202730", "MAN", async () => Response.json([])), /no recognizable subjects/);
});
