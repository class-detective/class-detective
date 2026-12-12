import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = mkdtempSync(join(tmpdir(), "class-detective-course-fallback-"));
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--typeRoots", dirname(dirname(fileURLToPath(import.meta.resolve("@types/node/package.json")))), "--rootDir", root, "--outDir", out, ...["lib/retrieveCourseSections.ts", "lib/courseCatalog.ts", "lib/courseSearch.ts", "app/planner/courseData.ts", "app/planner/savedCourseValidation.ts"].map((file) => join(root, file))], { stdio: "inherit" });
const { retrieveCourseSections, retrieveCourseSectionSnapshot } = (await import(pathToFileURL(join(out, "lib/retrieveCourseSections.js")).href)).default;
const { fetchFromSis } = (await import(pathToFileURL(join(out, "lib/courseCatalog.js")).href)).default;
const { groupSections, formatSeatsOpen } = (await import(pathToFileURL(join(out, "lib/courseSearch.js")).href)).default;
const { readResults, fetchCourses } = (await import(pathToFileURL(join(out, "app/planner/courseData.js")).href)).default;
const { catalogCredits } = (await import(pathToFileURL(join(out, "lib/uhCourseData.js")).href)).default;
const { checkSavedCourse } = (await import(pathToFileURL(join(out, "app/planner/savedCourseValidation.js")).href)).default;
const { loadWithFallback, snapshotHeaders } = (await import(pathToFileURL(join(out, "lib/courseSnapshot.js")).href)).default;

const query = { termCode: "202730", subjectCode: "ICS", campusCode: "MAN" };
const base = { ssbsectCrn: "54558", ssbsectSubjCode: "ICS", ssbsectCrseNumb: "3140", ssbsectSeqNumb: "001" };
const fixtures = {
  "section-counts": [{ crn: "54558", subjCode: "ICS", crseNumb: "3140", seqNumb: "001", creditHrs: 4, seatsAvail: 0, enrl: 20, maxEnrl: 20, waitAvail: 2, waitCount: 0 }],
  "base-section": [{ ...base, spridenFirstName: "Test", spridenLastName: "One" }, { ...base, spridenFirstName: "Test", spridenLastName: "Two" }],
  courses: [{ ssbsectCrn1: "54558", title: "Software Engineering", creditHrLow: "3" }],
  "course-desc": [{ ssbsectCrn1: "54558", textNarrative: "Pre: ICS 211." }],
  meetings: [{ crn: "54558", monDay: "M", beginTime: "0900", endTime: "1000", bldgCode: "TEST", roomCode: "101" }],
  "section-attrib": [{ crn: "54558", attrCode: "WI", desc: "Writing Intensive" }],
};

function mockUh(t, overrides = {}) {
  const called = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    const endpoint = url.pathname.split("/").at(-1);
    called.push(endpoint);
    for (const [key, value] of Object.entries(query)) assert.equal(url.searchParams.get(key), value);
    assert.ok(init.signal instanceof AbortSignal);
    const data = Object.hasOwn(overrides, endpoint) ? overrides[endpoint] : fixtures[endpoint];
    if (data instanceof Error) throw data;
    if (typeof data === "number") return new Response(null, { status: data });
    return Response.json(data);
  });
  return called;
}

test("normal retrieval preserves section-specific credits and known enrollment counts", async (t) => {
  mockUh(t);
  const [section] = await retrieveCourseSections(query);
  assert.equal(section.credits, 4);
  assert.equal(section.seatsAvailable, 0);
  assert.equal(section.waitlistCount, 0);
  assert.equal(formatSeatsOpen(groupSections([section])[0].seatsOpen), "Full");
});

test("400 on section-counts reconstructs unique sections and keeps enrollment unknown", async (t) => {
  mockUh(t, { "section-counts": 400 });
  const sections = await retrieveCourseSections(query);
  assert.equal(sections.length, 1);
  const [section] = sections;
  assert.equal(section.crn, "54558");
  assert.equal(section.section, "001");
  assert.equal(section.title, "Software Engineering");
  assert.equal(section.description, "Pre: ICS 211.");
  assert.equal(section.credits, 3);
  assert.equal(section.instructors.length, 2);
  assert.equal(section.meetings[0].startTime, "9:00 AM");
  assert.equal(section.attributes[0].code, "WI");
  for (const key of ["seatsAvailable", "enrollment", "maximumEnrollment", "waitlistAvailable", "waitlistCount"]) assert.equal(section[key], null);
  assert.equal(formatSeatsOpen(groupSections(sections)[0].seatsOpen), "Seats unknown");
  const [planned] = readResults(sections, query.termCode);
  assert.equal(planned.credits, 3);
  assert.equal(planned.code, "ICS 314");
  assert.equal(planned.meetings[0].startTime, "9:00 AM");
});

test("network failures and empty counts with available sections also fall back", async (t) => {
  mockUh(t, { "section-counts": new Error("timeout") });
  assert.equal((await retrieveCourseSections(query))[0].seatsAvailable, null);
  t.mock.restoreAll();
  mockUh(t, { "section-counts": [] });
  assert.equal((await retrieveCourseSections(query))[0].seatsAvailable, null);
});

test("empty successful catalog stays empty", async (t) => {
  mockUh(t, Object.fromEntries(Object.keys(fixtures).map((key) => [key, []])));
  assert.deepEqual(await retrieveCourseSections(query), []);
});

test("counts failure with no usable fallback must not look like an empty successful search", async (t) => {
  mockUh(t, { "section-counts": 400, "base-section": [] });
  await assert.rejects(retrieveCourseSections(query), /No usable section records/);
});

test("failure to retrieve prerequisites still fails safely", async (t) => {
  mockUh(t, { "section-counts": 400, "course-desc": 503 });
  await assert.rejects(retrieveCourseSections(query), /course-desc failed/);
  await assert.rejects(fetchFromSis(query.termCode, query.subjectCode, query.campusCode), /course-desc failed/);
});

test("shared eligibility catalog uses base sections only when counts are unavailable", async (t) => {
  const called = mockUh(t, { "section-counts": 400 });
  assert.deepEqual(await fetchFromSis(query.termCode, query.subjectCode, query.campusCode), [{ subject: "ICS", courseNumber: "314", title: "Software Engineering", description: "Pre: ICS 211." }]);
  assert.ok(called.includes("base-section"));
  t.mock.restoreAll();
  const normal = mockUh(t);
  assert.equal((await fetchFromSis(query.termCode, query.subjectCode, query.campusCode)).length, 1);
  assert.ok(!normal.includes("base-section"));
});

test("a course with some unknown seat counts never claims a complete total", () => {
  const course = { subject: "ICS", courseNumber: "314", title: "Software Engineering", credits: 3 };
  const section = (seatsAvailable) => ({ ...course, seatsAvailable });
  for (const seats of [[0, null], [null, 5], [5, null]]) assert.equal(groupSections(seats.map(section))[0].seatsOpen, null);
  assert.equal(groupSections([section(-2), section(0), section(5)])[0].seatsOpen, 5);
  assert.equal(formatSeatsOpen(5), "5 seats open");
});

test("fallback credit data preserves fixed and variable credit values without inventing missing credits", () => {
  assert.equal(catalogCredits({ creditHrLow: 3, creditHrHigh: 3 }), 3);
  assert.equal(catalogCredits({ creditHrLow: 1, creditHrHigh: 3 }), "1-3");
  assert.equal(catalogCredits({ creditHrLow: 0 }), 0);
  assert.equal(catalogCredits({ creditHrLow: "" }), null);
  assert.equal(catalogCredits({}), null);
});


test("snapshot quality distinguishes complete, enrollment-only partial and missing catalog records", async (t) => {
  mockUh(t);
  const complete = await retrieveCourseSectionSnapshot(query);
  assert.equal(complete.complete, true);
  assert.equal(complete.cacheable, true);
  t.mock.restoreAll();
  mockUh(t, { "section-counts": 400 });
  const partial = await retrieveCourseSectionSnapshot(query);
  assert.equal(partial.complete, false);
  assert.equal(partial.cacheable, true);
  t.mock.restoreAll();
  mockUh(t, { "course-desc": [] });
  const incomplete = await retrieveCourseSectionSnapshot(query);
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.cacheable, false);
});

test("a truncated enrollment response is not a complete or cacheable section list", async (t) => {
  mockUh(t, { "base-section": [...fixtures["base-section"], { ...base, ssbsectCrn: "54559", ssbsectSeqNumb: "002" }] });
  const snapshot = await retrieveCourseSectionSnapshot(query);
  assert.equal(snapshot.complete, false);
  assert.equal(snapshot.cacheable, false);
});


test("missing meeting records cannot be treated as a confirmed schedule change", async (t) => {
  mockUh(t, { meetings: [] });
  const snapshot = await retrieveCourseSectionSnapshot(query);
  assert.equal(snapshot.data.length, 1);
  assert.deepEqual(snapshot.data[0].meetings, []);
  assert.equal(snapshot.complete, false);
  assert.equal(snapshot.cacheable, false);
});

test("meeting coverage is required for every returned section, not just the subject", async (t) => {
  mockUh(t, {
    "section-counts": [...fixtures["section-counts"], { ...fixtures["section-counts"][0], crn: "54559", seqNumb: "002" }],
    "base-section": [...fixtures["base-section"], { ...base, ssbsectCrn: "54559", ssbsectSeqNumb: "002" }],
    courses: [...fixtures.courses, { ...fixtures.courses[0], ssbsectCrn1: "54559" }],
    "course-desc": [...fixtures["course-desc"], { ...fixtures["course-desc"][0], ssbsectCrn1: "54559" }],
  });
  const snapshot = await retrieveCourseSectionSnapshot(query);
  assert.equal(snapshot.data.length, 2);
  assert.equal(snapshot.complete, false);
  assert.equal(snapshot.cacheable, false);
});

test("orphan meeting and description records indicate a truncated section list", async (t) => {
  for (const [endpoint, orphan] of [
    ["meetings", { ...fixtures.meetings[0], crn: "54559" }],
    ["course-desc", { ...fixtures["course-desc"][0], ssbsectCrn1: "54559" }],
  ]) {
    mockUh(t, { [endpoint]: [...fixtures[endpoint], orphan] });
    const snapshot = await retrieveCourseSectionSnapshot(query);
    assert.equal(snapshot.data.length, 1);
    assert.equal(snapshot.complete, false, endpoint);
    assert.equal(snapshot.cacheable, false, endpoint);
    t.mock.restoreAll();
  }
});

test("explicit asynchronous or TBA meeting records do not require days or times", async (t) => {
  mockUh(t, { meetings: [{ crn: "54558", mtypCode: "LEC", beginTime: "", endTime: "" }] });
  const snapshot = await retrieveCourseSectionSnapshot(query);
  assert.equal(snapshot.complete, true);
  assert.equal(snapshot.cacheable, true);
  assert.equal(snapshot.data[0].meetings[0].days, "");
  assert.equal(snapshot.data[0].meetings[0].startTime, "");
});

test("incomplete meetings preserve a good cache and cannot trigger Planner changes on a cold cache", async (t) => {
  mockUh(t);
  const good = await retrieveCourseSectionSnapshot(query);
  const [saved] = readResults(good.data, query.termCode);
  t.mock.restoreAll();
  mockUh(t, { meetings: [] });
  const partial = await retrieveCourseSectionSnapshot(query);
  t.mock.restoreAll();

  const original = { data: good.data, complete: true, fetchedAt: new Date() };
  const warm = { read: async () => original, write: async () => assert.fail("must not overwrite good cache") };
  const cold = { read: async () => null, write: async () => assert.fail("must not cache incomplete meeting data") };
  for (const store of [warm, cold]) {
    const response = await loadWithFallback("test", async () => partial, store);
    t.mock.method(globalThis, "fetch", async () => Response.json(response.data, { headers: snapshotHeaders(response) }));
    const result = await fetchCourses(query.termCode, query.subjectCode, true);
    assert.equal(result.completeLive, false);
    assert.equal(checkSavedCourse(saved, result, query.termCode).status, "unverified");
    t.mock.restoreAll();
  }
});
