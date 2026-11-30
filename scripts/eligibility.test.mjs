import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = mkdtempSync(join(tmpdir(), "class-detective-eligibility-"));
const base = resolve(dirname(fileURLToPath(import.meta.url)), "../lib");
try {
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--typeRoots", dirname(dirname(fileURLToPath(import.meta.resolve("@types/node/package.json")))), "--outDir", out, ...["eligibilityChecker.ts", "prerequisiteParser.ts", "eligibilityService.ts", "eligibilityHistory.ts"].map(file => join(base, file))], { stdio: "inherit" });
} catch (error) {
  rmSync(out, { recursive: true, force: true });
  throw error;
}
after(() => rmSync(out, { recursive: true, force: true }));
const load = async file => (await import(pathToFileURL(join(out, file)).href)).default;
const { evaluateCourseEligibility, evaluatePlannedCourseEligibility, unavailableHistory } = await load("eligibilityService.js");
const { getEligibilityHistory } = await load("eligibilityHistory.js");
const record = (courseNumber, grade = "B", status = "completed", subject = "ICS") => ({ subject, courseNumber, grade, status });
const history = (...courses) => ({ source: "account", courses });
const evaluate = (description, academicHistory, courseNumber = "311") => evaluateCourseEligibility({ subject: "ICS", courseNumber, description }, academicHistory);

test("missing history is not the same as an empty transcript", () => {
  assert.equal(evaluate("Pre: 211.", unavailableHistory).status, "unchecked");
  assert.equal(evaluate("Pre: 211.", history()).status, "ineligible");
});
test("completed courses take precedence over prerequisites", () => {
  assert.equal(evaluate("Pre: 211.", history(record("311"))).status, "completed");
  assert.notEqual(evaluate("Pre: 211.", history(record("311", "F"))).status, "completed");
});
test("AND requirements use the existing checker", () => {
  assert.equal(evaluate("Pre: 211 and 241.", history(record("211"), record("241"))).status, "eligible");
  assert.equal(evaluate("Pre: 211 and 241.", history(record("211"))).status, "ineligible");
});
test("OR alternatives use the existing checker", () => {
  assert.equal(evaluate("Pre: 211 or 241.", history(record("241"))).status, "eligible");
  assert.equal(evaluate("Pre: 211 or 241.", history()).status, "ineligible");
});
test("in-progress courses are projected rather than confirmed", () => {
  assert.equal(evaluate("Pre: 211.", history(record("211", null, "in_progress"))).status, "projected");
});
test("unsuccessful attempts do not satisfy prerequisites", () => {
  assert.equal(evaluate("Pre: 211.", history(record("211", "D"))).status, "ineligible");
});
test("consent is approval required", () => {
  assert.equal(evaluate("Pre: consent.", history()).status, "approval_required");
});
test("standing and major restrictions are evaluated without a Pre marker", () => {
  assert.equal(evaluate("Junior standing required.", history()).status, "review_required");
  assert.equal(evaluate("Computer Science majors only.", history()).status, "review_required");
});
test("missing descriptions require review", () => {
  assert.equal(evaluate(undefined, history()).status, "review_required");
});
test("no listed prerequisites and known empty history can be eligible", () => {
  assert.equal(evaluate("Introduction to computing.", history()).status, "eligible");
});
test("plural prerequisite labels are parsed", () => {
  assert.equal(evaluate("Prerequisites: 211.", history()).status, "ineligible");
});
test("planner and course pages use equivalent results", () => {
  const h = history(record("211"));
  assert.deepEqual(evaluatePlannedCourseEligibility({ code: "ICS 311", description: "Pre: 211 and 241." }, h), evaluate("Pre: 211 and 241.", h));
});
test("fictional history is development-only and isolated", async () => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.deepEqual(await getEligibilityHistory("student"), unavailableHistory);
    process.env.NODE_ENV = "development";
    assert.deepEqual(await getEligibilityHistory(""), unavailableHistory);
    const first = await getEligibilityHistory("student");
    assert.equal(first.source, "preview");
    first.courses.length = 0;
    assert.ok((await getEligibilityHistory("student")).courses.length > 0);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
