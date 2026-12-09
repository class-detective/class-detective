import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = mkdtempSync(join(tmpdir(), "class-detective-eligibility-"));
const base = resolve(dirname(fileURLToPath(import.meta.url)), "../lib");
try {
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--typeRoots", dirname(dirname(fileURLToPath(import.meta.resolve("@types/node/package.json")))), "--outDir", out, ...["eligibilityChecker.ts", "prerequisiteParser.ts", "eligibilityService.ts", "eligibilityHistory.ts", "courseInfo.ts"].map(file => join(base, file))], { stdio: "inherit" });
  const generatedParser = join(base, "generatedPrerequisiteParser.js");
  if (existsSync(generatedParser)) copyFileSync(generatedParser, join(out, "generatedPrerequisiteParser.js"));
} catch (error) {
  rmSync(out, { recursive: true, force: true });
  throw error;
}
after(() => rmSync(out, { recursive: true, force: true }));
const load = async file => (await import(pathToFileURL(join(out, file)).href)).default;
const { evaluateCourseEligibility, evaluatePlannedCourseEligibility, unavailableHistory } = await load("eligibilityService.js");
const { getEligibilityHistory } = await load("eligibilityHistory.js");
const { splitDescription } = await load("courseInfo.js");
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

test("abbreviated math alternatives retain the department for every course", () => {
  const description = "Pre: MATH 215 or 241 or 251A.";
  for (const number of ["215", "241", "251A"]) {
    assert.equal(evaluate(description, history(record(number, "B", "completed", "MATH")), "141").status, "eligible");
    assert.equal(evaluate(description, history(record(number)), "141").status, "ineligible");
  }
});

test("nested AND and OR requirements require one course from each group", () => {
  const description = "Pre: (211 or ECE 205) and (241 or ECE 362).";
  assert.equal(evaluate(description, history(record("205", "B", "completed", "ECE"), record("241"))).status, "eligible");
  assert.equal(evaluate(description, history(record("205", "B", "completed", "ECE"))).status, "ineligible");
  assert.equal(evaluate(description, history(record("211"), record("362", "B", "completed", "ECE"))).status, "eligible");
});

test("mandatory consent without a prerequisite label never confirms eligibility", () => {
  assert.ok(["review_required", "approval_required"].includes(evaluate("Instructor consent required.", history()).status));
});

test("a missing standalone corequisite never confirms eligibility", () => {
  const result = evaluateCourseEligibility({ subject: "BOT", courseNumber: "201L", description: "Corequisite: 201." }, history());
  assert.ok(["review_required", "ineligible"].includes(result.status));
});

test("a specific B requirement is not satisfied by a C", () => {
  assert.ok(["review_required", "ineligible"].includes(evaluate("Pre: a grade of B in ICS 211.", history(record("211", "C"))).status));
});

test("recommended experience is not a mandatory prerequisite", () => {
  assert.equal(evaluate("Pre: Recommended: computer experience.", history()).status, "eligible");
});

test("consent is an alternative rather than a mandatory extra requirement", () => {
  assert.equal(evaluate("Pre: 211 or consent.", history(record("211"))).status, "eligible");
  assert.equal(evaluate("Pre: 211 or consent.", history()).status, "approval_required");
});

test("a successful retake satisfies a prerequisite after an unsuccessful attempt", () => {
  assert.equal(evaluate("Pre: 211.", history(record("211", "F"), record("211", "B"))).status, "eligible");
});

test("withdrawn and incomplete attempts do not confirm eligibility", () => {
  for (const grade of ["W", "I", "NC", "F", null]) {
    assert.notEqual(evaluate("Pre: 211.", history(record("211", grade))).status, "eligible");
  }
});

test("permitted concurrent enrollment differs from an ordinary in-progress prerequisite", () => {
  const h = history(record("211", null, "in_progress"));
  assert.equal(evaluate("Pre: 211.", h).status, "projected");
  assert.equal(evaluate("Pre: 211 (or concurrent).", h).status, "eligible");
  assert.ok(["review_required", "ineligible"].includes(evaluate("Pre: 211 (or concurrent).", history()).status));
});

test("unknown placement requirements do not silently become eligible", () => {
  assert.equal(evaluate("Pre: 211 and placement test.", history(record("211"))).status, "review_required");
});


test("corequisite explanations preserve explicit departments", () => {
  const result = evaluate("Pre: ICS 211. Corequisite: PHYS 170L.", history(record("211")));
  assert.equal(result.status, "review_required");
  assert.ok(result.messages.some(message => message.includes("same semester: PHYS 170L")));
  assert.ok(result.messages.every(message => !message.includes("ICS PHYS")));
});

test("standalone abbreviated corequisite explanations use the course department", () => {
  const result = evaluateCourseEligibility({ subject: "BOT", courseNumber: "201L", description: "Corequisite: 201." }, history());
  assert.equal(result.status, "review_required");
  assert.ok(result.messages.some(message => message.includes("same semester: BOT 201")));
});

test("course summaries do not repeat labeled corequisites", () => {
  assert.deepEqual(splitDescription("An introduction. Pre: ICS 211. Corequisite: PHYS 170L. Additional information."), {
    summary: "An introduction. Additional information.", prerequisites: "ICS 211"
  });
  assert.deepEqual(splitDescription("Lab course. Corequisite: 201."), {
    summary: "Lab course.", prerequisites: null
  });
});
