import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = mkdtempSync(join(tmpdir(), "class-detective-saved-courses-"));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--rootDir", root, "--outDir", out, join(root, "app/planner/savedCourseValidation.ts")], { stdio: "inherit" });
const { checkSavedCourse } = (await import(pathToFileURL(join(out, "app/planner/savedCourseValidation.js")).href)).default;
const { fetchCourses, courseCanBeSelected, upsertCourse } = (await import(pathToFileURL(join(out, "app/planner/courseData.js")).href)).default;

const term = "202730";
const meeting = { days: "MWF", startTime: "9:00 AM", endTime: "9:50 AM", startDate: "", endDate: "", building: "TEST", room: "100", meetingType: "LEC" };
const saved = { status: "scheduled", termCode: term, code: "ICS 314", crn: "12345", section: "001", credits: 3, name: "Software Engineering", description: "Pre: ICS 211.", instructors: ["Test One", "Test Two"], meetings: [meeting], colorIndex: 4 };
const live = (courses) => ({ courses, cachedAt: null, completeLive: true });
const alternate = { ...saved, crn: "12346", section: "002", meetings: [{ ...meeting, startTime: "11:00 AM", endTime: "11:50 AM" }], colorIndex: undefined };

test("unchanged sections ignore instructor and meeting order, whitespace and color", () => {
  const second = { ...meeting, days: "T", room: "200" };
  assert.deepEqual(checkSavedCourse({ ...saved, meetings: [meeting, second] }, live([{ ...saved, instructors: [...saved.instructors].reverse(), meetings: [second, meeting], description: " Pre:  ICS 211. ", colorIndex: 1 }]), term), { status: "current" });
});
test("complete live data distinguishes missing CRNs, reused CRNs, and wrong semesters", () => {
  for (const sections of [[], [alternate], [{ ...saved, code: "ICS 311" }]]) assert.equal(checkSavedCourse(saved, live(sections), term).status, "missing");
  assert.equal(checkSavedCourse(saved, live([saved]), "202830").status, "unverified");
});
test("changed section information is reported without changing saved data", () => {
  const before = JSON.stringify(saved);
  const changed = { ...saved, credits: 4, section: "003", name: "New title", instructors: ["New Instructor"], meetings: [{ ...meeting, room: "200" }], description: "Pre: ICS 311." };
  assert.deepEqual(checkSavedCourse(saved, live([changed]), term), { status: "changed", changes: ["section number", "title", "credits", "instructors", "meeting times or locations", "description or prerequisites"] });
  assert.equal(JSON.stringify(saved), before);
});
test("cached, partial, failed and unknown metadata never mark sections missing or changed", () => {
  for (const result of [null, undefined, { ...live([]), cachedAt: "2026-12-09T00:00:00Z" }, { ...live([]), completeLive: false }, live([{ ...saved, credits: null }]), live([{ ...saved, name: "" }])]) assert.equal(checkSavedCourse(saved, result, term).status, "unverified");
});
test("provisional course checks require complete live data", () => {
  const provisional = { ...saved, status: "provisional", referenceTermCode: "202630", crn: null, section: null, instructors: [], meetings: [] };
  assert.equal(checkSavedCourse(provisional, live([alternate]), term).status, "available");
  assert.equal(checkSavedCourse(provisional, live([]), term).status, "missing");
  assert.equal(checkSavedCourse(provisional, { ...live([]), completeLive: false }, term).status, "unverified");
  assert.equal(courseCanBeSelected([provisional], alternate), true);
});
test("explicit replacement preserves the planned course, ordering, and color", () => {
  const other = { ...saved, code: "ICS 311", crn: "22222", meetings: [] };
  assert.equal(courseCanBeSelected([saved], alternate), false);
  assert.equal(courseCanBeSelected([saved], alternate, true), true);
  assert.deepEqual(upsertCourse([other, saved], alternate, true), [other, { ...alternate, colorIndex: 4 }]);
  assert.deepEqual(upsertCourse([saved], { ...saved, credits: 4 }, true), [{ ...saved, credits: 4 }]);
});
test("replacement still rejects overlapping meetings, duplicate CRNs, and different terms", () => {
  const other = { ...alternate, code: "ICS 311", crn: "22222" };
  const courses = [saved, other];
  assert.equal(courseCanBeSelected(courses, alternate, true), false);
  assert.equal(upsertCourse(courses, alternate, true), courses);
  assert.equal(courseCanBeSelected([saved, { ...other, crn: alternate.crn, meetings: [] }], alternate, true), false);
  assert.equal(courseCanBeSelected([saved], { ...alternate, termCode: "202830" }, true), false);
});
test("fetch requires explicit live and complete headers and bypasses the local cache on recheck", async (t) => {
  const raw = { subject: "ICS", courseNumber: "3140", crn: "12345", section: "001", title: "Software Engineering", credits: 3 };
  const headers = { "X-Course-Data-Source": "live", "X-Course-Data-Completeness": "complete" };
  let response = Response.json([raw], { headers });
  const fetch = t.mock.method(globalThis, "fetch", async () => response);
  assert.equal((await fetchCourses(term, "ICS", true)).completeLive, true);
  assert.equal((await fetchCourses(term, "ICS")).completeLive, true);
  assert.equal(fetch.mock.callCount(), 1);
  for (const next of [Response.json([]), Response.json([], { headers: { ...headers, "X-Course-Data-Source": "cached" } }), Response.json([], { headers: { ...headers, "X-Course-Data-Completeness": "partial" } }), Response.json([raw, {}], { headers }), Response.json([{ ...raw, subject: "MATH" }], { headers })]) {
    response = next;
    assert.equal((await fetchCourses(term, "ICS", true)).completeLive, false);
  }
  response = Response.json([], { headers });
  assert.equal((await fetchCourses(term, "ICS", true)).completeLive, true);
  response = new Response(null, { status: 500 });
  await assert.rejects(fetchCourses(term, "ICS", true), /Unable to retrieve/);
});
