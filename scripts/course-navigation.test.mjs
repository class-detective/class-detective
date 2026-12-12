import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = mkdtempSync(join(tmpdir(), "class-detective-course-navigation-"));
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--rootDir", root, "--outDir", out, join(root, "lib/courseInfo.ts")], { stdio: "inherit" });
const { courseHref, plannedCourseHref, courseTermLabel, courseTermFromSemester, courseTermOptions, parseCourseKey } = (await import(pathToFileURL(join(out, "lib/courseInfo.js")).href)).default;

test("course links preserve semester and campus and normalize padded codes", () => {
  assert.equal(courseHref("ICS", "111L0", { termCode: "202710", campusCode: "HIL" }), "/courses/ICS-111L?termCode=202710&campusCode=HIL&semester=Fall+2026");
  assert.equal(courseHref("ICS", "314"), "/courses/ICS-314");
});

test("scheduled planner links use the selected section term", () => {
  assert.equal(plannedCourseHref("ICS 314", "202810"), "/courses/ICS-314?termCode=202810&campusCode=MAN&semester=Fall+2027");
});

test("provisional links identify the reference and planned terms", () => {
  assert.equal(plannedCourseHref("ICS 314", "202830", "202730"), "/courses/ICS-314?termCode=202730&campusCode=MAN&semester=Spring+2027&plannedTermCode=202830");
  assert.equal(plannedCourseHref("ICS 314", "202730", "202730"), "/courses/ICS-314?termCode=202730&campusCode=MAN&semester=Spring+2027");
});

test("term codes and labels handle academic-year fall and extension terms", () => {
  assert.equal(courseTermFromSemester("Fall 2026"), "202710");
  assert.equal(courseTermFromSemester("Spring 2027"), "202730");
  assert.equal(courseTermFromSemester("Summer 2026"), "202640");
  assert.equal(courseTermLabel("202713"), "Fall Extension 2026");
  assert.equal(courseTermLabel("202733"), "Spring Extension 2027");
  assert.equal(courseTermLabel("202643"), "Summer Extension 2026");
  assert.equal(courseTermFromSemester("invalid"), undefined);
});

test("semester choices include the current term without duplicates", () => {
  const options = courseTermOptions("202830");
  assert.equal(options[0], "202830");
  assert.equal(courseTermOptions("202730").filter((term) => term === "202730").length, 1);
  assert.ok(options.includes("202710"));
  assert.ok(!courseTermOptions("invalid").includes("invalid"));
});

test("malformed encoded course keys do not crash", () => {
  assert.equal(parseCourseKey("%ZZ"), null);
  assert.deepEqual(parseCourseKey("ICS%20111L0"), { subject: "ICS", courseNumber: "111L" });
});

test("API course keys normalize non-zero campus suffixes", () => {
  assert.deepEqual(parseCourseKey("ICS-3142"), { subject: "ICS", courseNumber: "314" });
  assert.deepEqual(parseCourseKey("ICS-111L2"), { subject: "ICS", courseNumber: "111L" });
  assert.equal(courseHref("ICS", "111L2"), "/courses/ICS-111L");
});
