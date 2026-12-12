import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = mkdtempSync(join(tmpdir(), "planner-course-search-"));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--rootDir", root, "--outDir", out, join(root, "app/planner/courseSearch.ts")], { stdio: "inherit" });
const { plannerSearch, matchingPlannerSections, fetchPlannerSubjects } = (await import(pathToFileURL(join(out, "app/planner/courseSearch.js")).href)).default;
const courses = [
  { code: "ICS 314", name: "Software Engineering I", crn: "1" },
  { code: "ICS 314", name: "", crn: "2" },
  { code: "ICS 314L", name: "Software Lab", crn: "3" },
  { code: "ICS 311", name: "Algorithms", crn: "4" },
  { code: "MATH 314", name: "Software Engineering", crn: "5" },
  { code: "ICS 400", name: "3D Graphics", crn: "6" },
];
const search = (subject, query, exact = false) => matchingPlannerSections(courses, plannerSearch(subject, query, exact)).map((course) => course.crn);

test("planner searches selected departments by normalized course number and partial number", () => {
  assert.deepEqual(search("ICS", "3140"), ["1", "2", "3"]);
  assert.deepEqual(search("ICS", "3142"), ["1", "2", "3"]);
  assert.deepEqual(search("ICS", "314L2"), ["3"]);
  assert.deepEqual(search("ICS", "31"), ["1", "2", "3", "4"]);
  assert.deepEqual(search("MATH", "314"), ["5"]);
  assert.deepEqual(search("ICS", ""), ["1", "2", "3", "4", "6"]);
  assert.deepEqual(search("ICS", "314L0"), ["3"]);
});
test("title searches are case-insensitive and retain all sections of the matching course", () => {
  assert.deepEqual(search("ICS", " software  ENGINEERING "), ["1", "2"]);
  assert.deepEqual(search("ICS", "3D"), ["6"]);
  assert.deepEqual(search("ICS", "algorithms"), ["4"]);
  assert.deepEqual(search("MATH", "algorithms"), []);
});
test("pasted full codes work without a department; replacement is exact", () => {
  for (const value of ["ICS 314", "ics3140", "ICS-314"]) assert.deepEqual(search("", value), ["1", "2", "3"]);
  assert.deepEqual(search("ICS", "ICS 314"), ["1", "2", "3"]);
  assert.deepEqual(search("MATH", "ICS 314", true), ["1", "2"]);
  assert.deepEqual(search("ICS", "MATH 314"), []);
  assert.equal(plannerSearch("", "314"), null);
  assert.equal(plannerSearch("", "Algorithms"), null);
});
test("department lookups are deduplicated and scoped to the source term", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(["MATH", "ICS", "ICS"], { headers: { "X-Course-Data-Source": "live", "X-Course-Data-Completeness": "complete" } }));
  const results = await Promise.all([fetchPlannerSubjects("202730"), fetchPlannerSubjects("202730")]);
  assert.deepEqual(results, [{ codes: ["ICS", "MATH"], cachedAt: null }, { codes: ["ICS", "MATH"], cachedAt: null }]);
  await fetchPlannerSubjects("202730");
  assert.equal(fetch.mock.callCount(), 1);
  await fetchPlannerSubjects("202830");
  assert.equal(fetch.mock.callCount(), 2);
  assert.match(fetch.mock.calls[1].arguments[0], /termCode=202830&campusCode=MAN/);
});
test("cached department data is labeled and failed or empty lookups can be retried", async (t) => {
  const cachedAt = "2026-12-09T00:00:00Z";
  let response = () => Response.json(["ICS"], { headers: { "X-Course-Data-Source": "cached", "X-Course-Cached-At": cachedAt } });
  const fetch = t.mock.method(globalThis, "fetch", async () => response());
  assert.deepEqual(await fetchPlannerSubjects("203030"), { codes: ["ICS"], cachedAt });
  response = () => new Response(null, { status: 503 });
  await assert.rejects(fetchPlannerSubjects("203030"), /Departments unavailable/);
  response = () => Response.json([]);
  await assert.rejects(fetchPlannerSubjects("203030"), /No departments/);
  response = () => Response.json(["MATH"]);
  assert.deepEqual(await fetchPlannerSubjects("203030"), { codes: ["MATH"], cachedAt: null });
  assert.equal(fetch.mock.callCount(), 4);
});
