import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = mkdtempSync(join(tmpdir(), "class-detective-account-data-"));
const base = resolve(dirname(fileURLToPath(import.meta.url)), "..");
try {
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--typeRoots", dirname(dirname(fileURLToPath(import.meta.resolve("@types/node/package.json")))), "--rootDir", base, "--outDir", out, ...["lib/transcriptValidation.ts", "app/academic-history/historyData.ts", "app/dashboard/dashboardData.ts", "app/planner/planValidation.ts"].map(file => join(base, file))], { stdio: "inherit" });
} catch (error) {
  rmSync(out, { recursive: true, force: true });
  throw error;
}
after(() => rmSync(out, { recursive: true, force: true }));
const load = async file => (await import(pathToFileURL(join(out, file)).href)).default;
const { isAcademicTranscript, toAcademicTranscript, transcriptFileName, MAX_TRANSCRIPT_COURSES } = await load("lib/transcriptValidation.js");
const { academicStatus, academicCourseKey, uniquePassedCourses } = await load("lib/academicGrades.js");
const { academicCourseHref, groupCourses, filterCourses, summarizeCourses } = await load("app/academic-history/historyData.js");
const { readAcademicSummary, readFriendsSummary, readSavedPlans } = await load("app/dashboard/dashboardData.js");
const { isSemesterPlanList, getPlanValidationError, MAX_SEMESTERS, MAX_COURSES_PER_SEMESTER } = await load("app/planner/planValidation.js");

const course = (overrides = {}) => ({ term: "Fall 2026", subject: "ICS", courseNumber: "211", title: "Programming", level: "UG", credits: 4, grade: "B", status: "completed", ...overrides });
const transcript = (...courses) => ({ schemaVersion: "1.0", courses });
const planned = (overrides = {}) => ({ status: "scheduled", termCode: "202730", crn: "12345", section: "001", code: "ICS 211", name: "Programming", credits: 4, instructors: [], meetings: [], ...overrides });
const semester = (overrides = {}) => ({ term: "Spring", year: 2027, courses: [planned()], ...overrides });

test("transcript validation rejects invalid course data and excessive records", () => {
  assert.equal(isAcademicTranscript(transcript(course())), true);
  assert.equal(isAcademicTranscript(transcript()), false);
  for (const value of [{ credits: -1 }, { credits: Infinity }, { credits: 100 }, { subject: " " }, { status: "unknown" }, { grade: 4 }]) {
    assert.equal(isAcademicTranscript(transcript(course(value))), false);
  }
  assert.equal(isAcademicTranscript(transcript(...Array.from({ length: MAX_TRANSCRIPT_COURSES + 1 }, () => course()))), false);
});

test("saved academic data strips identifying metadata and uses generic filenames", () => {
  const input = { ...transcript(course({ studentId: "0000", originalFileName: "Jane Sample.pdf" })), student: { firstName: "Jane", studentId: "0000" }, institution: "Test College", fileName: "Jane Sample.pdf" };
  assert.deepEqual(toAcademicTranscript(input), transcript(course()));
  assert.equal(transcriptFileName("pdf"), "transcript.pdf");
  assert.equal(transcriptFileName("csv"), "transcript.csv");
});

test("academic history preserves retakes and sorts terms newest first", () => {
  const older = course({ term: "Fall 2025", grade: "F" });
  const newer = course({ term: "Spring 2026" });
  const current = course({ term: "Fall 2026", courseNumber: "314", grade: null, status: "in_progress", credits: 3 });
  const courses = [older, current, newer];
  assert.deepEqual(groupCourses(courses).map(group => group.term), ["Fall 2026", "Spring 2026", "Fall 2025"]);
  assert.deepEqual(filterCourses(courses, "ics211", "all"), [older, newer]);
  assert.deepEqual(filterCourses(courses, "", "in_progress"), [current]);
  assert.deepEqual(summarizeCourses(courses), { total: 3, completed: 1, inProgress: 1, credits: 11, counts: { passed: 1, failed: 1, withdrawn: 0, incomplete: 0, in_progress: 1, audit: 0, pending: 0, unknown: 0 } });
});

test("academic grades distinguish outcomes without changing stored transcript status", () => {
  const cases = {
    passed: ["A+", "a-", "B", "C-", "D+", "D", "D-", " CR ", "P", "S", "CE"],
    failed: ["F", "NC", "NP", "U"],
    withdrawn: ["W", "WP", "WF"],
    incomplete: ["I", "IF", "I/F", "I/B+", "I / NC"],
    in_progress: ["***"],
    audit: ["L", "AU"],
    pending: ["RD", "N"],
    unknown: ["", null, "NG", "X", "A*"],
  };
  for (const [status, grades] of Object.entries(cases)) {
    for (const grade of grades) assert.equal(academicStatus(course({ grade })), status, String(grade));
  }
  assert.equal(academicStatus(course({ grade: null, status: "in_progress" })), "in_progress");
  assert.equal(academicStatus(course({ grade: "W", status: "in_progress" })), "withdrawn");
  assert.equal(academicStatus(course({ grade: "B", status: "in_progress" })), "passed");
});

test("history and dashboard count unique passed codes while retaining all attempts", () => {
  const first = course({ term: "Fall 2024", grade: "C" });
  const latest = course({ term: "Fall 2025", subject: " ics ", courseNumber: "2110", grade: "A" });
  const failedRetake = course({ term: "Fall 2026", grade: "F" });
  const ongoing = course({ term: "Spring 2027", grade: null, status: "in_progress" });
  const transfer = course({ subject: "ENG", courseNumber: "100", grade: "CR", level: "Transfer" });
  const other = ["W", "I/F", "NC", "RD", "L", null].map((grade, index) => course({ courseNumber: String(300 + index), grade }));
  const lab = course({ courseNumber: "211L", grade: "D" });
  const courses = [first, latest, failedRetake, ongoing, transfer, ...other, lab];
  assert.equal(academicCourseKey(latest), "ICS 211");
  assert.equal(academicCourseKey(lab), "ICS 211L");
  assert.deepEqual(uniquePassedCourses(courses), [transfer, lab, latest]);
  const summary = summarizeCourses(courses);
  assert.equal(summary.total, 12);
  assert.equal(summary.completed, 3);
  assert.equal(summary.inProgress, 1);
  assert.equal(summary.credits, 48);
  assert.equal(summary.counts.passed, 4);
  assert.equal(summary.counts.failed, 2);
  assert.deepEqual(filterCourses(courses, "", "failed"), [failedRetake, other[2]]);
  assert.deepEqual(filterCourses(courses, "", "withdrawn"), [other[0]]);
  assert.deepEqual(filterCourses(courses, "", "incomplete"), [other[1]]);
  assert.deepEqual(filterCourses(courses, "", "unknown"), [other[5]]);
  assert.equal(filterCourses(courses, "", "all").length, courses.length);
  const dashboard = readAcademicSummary({ transcript: { transcript: { courses } } });
  assert.equal(dashboard.completedCourses.length, summary.completed);
  assert.equal(dashboard.inProgressCount, 1);
  assert.equal(dashboard.completedCourses.find(item => item.code === "ICS 211").term, "Fall 2025");
  assert.equal(dashboard.completedCourses.find(item => item.code === "ENG 100").transfer, true);
  assert.equal(courses[0], first);
});

test("dashboard distinguishes no transcript from invalid transcript data", () => {
  assert.deepEqual(readAcademicSummary({ transcript: null }), { hasTranscript: false, completedCourses: [], inProgressCount: 0 });
  assert.throws(() => readAcademicSummary({}), /Invalid transcript response/);
  assert.throws(() => readAcademicSummary({ transcript: { transcript: { courses: [course({ status: "unknown" })] } } }), /Invalid transcript course/);
});

test("dashboard counts accepted friends and incoming requests separately", () => {
  const friend = { id: "1", name: "Jane Sample", major: "Computer Science" };
  assert.deepEqual(readFriendsSummary({ friends: [{ ...friend, friendCode: "123456" }], incoming: [{ ...friend, id: "2" }], outgoing: [{ ...friend, id: "3" }] }), { friends: [friend], incomingCount: 1 });
  assert.throws(() => readFriendsSummary({ friends: [], incoming: [{}] }), /Invalid friends response/);
});

test("planner validation enforces semester and course limits", () => {
  assert.equal(isSemesterPlanList([semester()]), true);
  const tooManySemesters = Array.from({ length: MAX_SEMESTERS + 1 }, () => semester());
  const tooManyCourses = [semester({ courses: Array.from({ length: MAX_COURSES_PER_SEMESTER + 1 }, () => planned()) })];
  assert.equal(isSemesterPlanList(tooManySemesters), false);
  assert.match(getPlanValidationError(tooManySemesters), /semesters/);
  assert.equal(isSemesterPlanList(tooManyCourses), false);
  assert.match(getPlanValidationError(tooManyCourses), /courses/);
});

test("planner validation rejects invalid scheduled and provisional courses", () => {
  const provisional = planned({ status: "provisional", referenceTermCode: "202630", crn: null, section: null });
  assert.equal(isSemesterPlanList([semester({ courses: [provisional] })]), true);
  for (const value of [planned({ credits: Infinity }), planned({ colorIndex: 8 }), planned({ crn: null }), { ...provisional, instructors: ["Instructor"] }]) {
    assert.equal(isSemesterPlanList([semester({ courses: [value] })]), false);
  }
});

test("dashboard orders saved plans chronologically without mutating the response", () => {
  const semesters = [semester({ term: "Fall" }), semester({ term: "Summer", year: 2026 }), semester()];
  assert.deepEqual(readSavedPlans({ semesters }).map(plan => [plan.term, plan.year]), [["Summer", 2026], ["Spring", 2027], ["Fall", 2027]]);
  assert.equal(semesters[0].term, "Fall");
  assert.throws(() => readSavedPlans({ semesters: [semester({ year: 1999 })] }), /Invalid planner response/);
});

test("academic history links valid catalog codes without assuming a historical offering or transfer equivalence", () => {
  assert.equal(academicCourseHref(course()), "/courses/ICS-211");
  assert.equal(academicCourseHref(course({ term: "Fall 2020", subject: " ics ", courseNumber: "111L0" })), "/courses/ICS-111L");
  assert.equal(academicCourseHref(course({ level: " Transfer " })), null);
  assert.equal(academicCourseHref(course({ courseNumber: "not-a-course" })), null);
  assert.equal(academicCourseHref(course({ subject: "%ZZ" })), null);
});

test("transcript identities preserve legitimate four-digit course numbers", () => {
  const courses = [
    course({ subject: "MATH", courseNumber: "1000", level: "Transfer" }),
    course({ subject: "MATH", courseNumber: "1001", level: "Transfer" }),
    course({ subject: "MATH", courseNumber: "1002", level: "Transfer" }),
    course({ subject: "MATH", courseNumber: "1001", term: "Spring 2027", level: "Transfer" }),
    course({ subject: "MATH", courseNumber: "1003" }),
  ];
  assert.equal(academicCourseKey(courses[0]), "MATH 1000");
  assert.equal(academicCourseKey(courses[1]), "MATH 1001");
  assert.equal(summarizeCourses(courses).completed, 4);
  assert.equal(readAcademicSummary({ transcript: { transcript: { courses } } }).completedCourses.length, 4);
  assert.equal(academicCourseHref(courses[4]), null);
});
