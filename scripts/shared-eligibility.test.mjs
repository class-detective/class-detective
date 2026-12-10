import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

// Compiles lib/sharedEligibility.ts and the eligibility code it uses, like eligibility.test.mjs.
const out = mkdtempSync(join(tmpdir(), "class-detective-shared-eligibility-"));
const base = resolve(dirname(fileURLToPath(import.meta.url)), "../lib");
try {
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--typeRoots", dirname(dirname(fileURLToPath(import.meta.resolve("@types/node/package.json")))), "--outDir", out, ...["sharedEligibility.ts", "eligibilityService.ts", "eligibilityChecker.ts", "prerequisiteParser.ts"].map((file) => join(base, file))], { stdio: "inherit" });
  const generatedParser = join(base, "generatedPrerequisiteParser.js");
  if (existsSync(generatedParser)) copyFileSync(generatedParser, join(out, "generatedPrerequisiteParser.js"));
} catch (error) {
  rmSync(out, { recursive: true, force: true });
  throw error;
}
after(() => rmSync(out, { recursive: true, force: true }));
const { findSharedEligibleCourses } = (await import(pathToFileURL(join(out, "sharedEligibility.js")).href)).default;

const course = (courseNumber, description, title = `ICS ${courseNumber} course`) => ({ subject: "ICS", courseNumber, title, description });
const passed = (courseNumber, grade = "B") => ({ subject: "ICS", courseNumber, grade, status: "completed" });
const inProgress = (courseNumber) => ({ subject: "ICS", courseNumber, grade: null, status: "in_progress" });
const keys = (courses) => courses.map(({ courseNumber, status }) => `${courseNumber}:${status}`);

test("a course with no prerequisites is shared when neither student has taken it", () => {
  assert.deepEqual(keys(findSharedEligibleCourses([course("101", "Introduction to computing.")], [], [])), ["101:eligible"]);
});

test("a course is left out when only one student meets the prerequisite", () => {
  const courses = [course("211", "Data structures. Pre: 111.")];
  assert.deepEqual(findSharedEligibleCourses(courses, [passed("111")], []), []);
  assert.deepEqual(keys(findSharedEligibleCourses(courses, [passed("111")], [passed("111", "A")])), ["211:eligible"]);
});

test("a course either student already completed is left out", () => {
  assert.deepEqual(findSharedEligibleCourses([course("111", "Intro.")], [passed("111")], []), []);
});

test("a prerequisite still in progress makes the course 'after current courses'", () => {
  const courses = [course("211", "Data structures. Pre: 111.")];
  assert.deepEqual(keys(findSharedEligibleCourses(courses, [inProgress("111")], [passed("111")])), ["211:after_current"]);
});

test("courses that need consent or review are not listed as eligible", () => {
  const courses = [course("499", "Directed reading. Pre: consent."), course("314", "")];
  assert.deepEqual(findSharedEligibleCourses(courses, [], []), []);
});

test("only the course and a combined status are returned, never either student's history", () => {
  const [result] = findSharedEligibleCourses([course("211", "Pre: 111.", "Data Structures")], [passed("111", "A")], [passed("111", "C")]);
  assert.deepEqual(result, { subject: "ICS", courseNumber: "211", title: "Data Structures", status: "eligible" });
});

test("results are sorted by course number", () => {
  const courses = [course("311", "Algorithms."), course("111", "Intro."), course("211", "Data structures.")];
  assert.deepEqual(findSharedEligibleCourses(courses, [], []).map(({ courseNumber }) => courseNumber), ["111", "211", "311"]);
});

test("mandatory restrictions exclude courses even when both friends meet the course prerequisites", () => {
  const offerings = [course("311", "Pre: ICS 211. Computer Science majors only."), course("312", "Pre: ICS 211. Departmental approval required."), course("313", "Pre: ICS 211 or consent.")];
  assert.deepEqual(keys(findSharedEligibleCourses(offerings, [passed("211")], [passed("211")])), ["313:eligible"]);
  assert.deepEqual(keys(findSharedEligibleCourses(offerings, [inProgress("211")], [passed("211")])), ["313:after_current"]);
});

test("shared eligibility respects exceptions and later courses without penalizing optional approval", () => {
  const offerings = [course("311", "Pre: ICS 211. Open to all majors except ICS majors."), course("312", "Pre: ICS 211; ICS majors only; ICS 241."), course("313", "Pre: ICS 211. No instructor consent required.")];
  assert.deepEqual(keys(findSharedEligibleCourses(offerings, [passed("211")], [passed("211")])), ["313:eligible"]);
});
