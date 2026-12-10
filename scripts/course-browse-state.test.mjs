import assert from "node:assert/strict";
import { test, after, beforeEach } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = mkdtempSync(join(tmpdir(), "class-detective-course-browse-"));
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--lib", "ES2022,DOM", "--rootDir", root, "--outDir", out, join(root, "lib/courseBrowseState.ts")], { stdio: "inherit" });
const {
  COURSE_BROWSE_CAMPUSES,
  courseCampusName,
  DEFAULT_COURSE_BROWSE_STATE,
  COURSE_BROWSE_STORAGE_KEY,
  parseCourseBrowseState,
  courseBrowseQuery,
  courseBrowseHref,
  initialCourseBrowseState,
  saveCourseBrowseState,
  readSavedCourseBrowseState,
  rememberCourseBrowseContext,
} = (await import(pathToFileURL(join(out, "lib/courseBrowseState.js")).href)).default;

test("catalog campus labels are readable and cover every supported campus code", () => {
  assert.equal(courseCampusName("MAN"), "UH Mānoa");
  assert.equal(courseCampusName("HIL"), "UH Hilo");
  assert.equal(courseCampusName(" man "), "UH Mānoa");
  assert.equal(courseCampusName("INVALID"), "Unknown campus");
  for (const campus of COURSE_BROWSE_CAMPUSES) {
    assert.equal(courseCampusName(campus.code), campus.name);
    assert.notEqual(campus.name, campus.code);
  }
});

function fakeSessionStorage() {
  const items = new Map();
  return {
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
    clear: () => items.clear(),
  };
}

beforeEach(() => {
  globalThis.window = { sessionStorage: fakeSessionStorage() };
});
after(() => {
  delete globalThis.window;
});

const browsed = {
  ...DEFAULT_COURSE_BROWSE_STATE,
  termCode: "202710",
  campusCode: "HIL",
  subject: "MATH",
  query: "calculus",
  days: ["W", "M"],
  startTime: "09:00",
  endTime: "12:00",
  instructor: "Jane Doe",
  level: "200",
  credits: "4",
  openKey: "MATH-241",
};

test("defaults produce a plain /courses link", () => {
  assert.equal(courseBrowseQuery(DEFAULT_COURSE_BROWSE_STATE), "");
  assert.equal(courseBrowseHref(DEFAULT_COURSE_BROWSE_STATE), "/courses");
});

test("every setting round-trips through the URL", () => {
  const href = courseBrowseHref(browsed);
  assert.equal(href, "/courses?termCode=202710&campusCode=HIL&subject=MATH&q=calculus&days=MW&start=09%3A00&end=12%3A00&instructor=Jane+Doe&level=200&credits=4&open=MATH-241");
  const parsed = parseCourseBrowseState(new URLSearchParams(href.split("?")[1]));
  assert.deepEqual(parsed, { ...browsed, days: ["M", "W"] });
});

test("invalid or stale values fall back instead of breaking the page", () => {
  const parsed = parseCourseBrowseState(new URLSearchParams({
    termCode: "199910",
    campusCode: "XYZ",
    subject: "<script>",
    days: "MXQF",
    start: "25:00",
    end: "noon",
    level: "250",
    credits: "lots",
    open: "../../etc",
    q: "x".repeat(500),
  }));
  assert.equal(parsed.termCode, DEFAULT_COURSE_BROWSE_STATE.termCode);
  assert.equal(parsed.campusCode, DEFAULT_COURSE_BROWSE_STATE.campusCode);
  assert.equal(parsed.subject, DEFAULT_COURSE_BROWSE_STATE.subject);
  assert.deepEqual(parsed.days, ["M", "F"]);
  assert.equal(parsed.startTime, "");
  assert.equal(parsed.endTime, "");
  assert.equal(parsed.level, "");
  assert.equal(parsed.credits, "");
  assert.equal(parsed.openKey, null);
  assert.equal(parsed.query.length, 100);
});

test("a reversed time window is put back in order", () => {
  const parsed = parseCourseBrowseState(new URLSearchParams({ start: "15:00", end: "08:30" }));
  assert.equal(parsed.startTime, "08:30");
  assert.equal(parsed.endTime, "15:00");
});

test("the URL wins over saved state, and saved state wins over defaults", () => {
  assert.deepEqual(initialCourseBrowseState(""), DEFAULT_COURSE_BROWSE_STATE);
  saveCourseBrowseState(browsed);
  assert.equal(initialCourseBrowseState("").subject, "MATH");
  assert.equal(initialCourseBrowseState("?subject=ICS&q=314").query, "314");
  assert.equal(initialCourseBrowseState("?subject=ICS&q=314").termCode, DEFAULT_COURSE_BROWSE_STATE.termCode);
});

test("Back to search starts on the course's context only when nothing is saved", () => {
  rememberCourseBrowseContext({ termCode: "202710", campusCode: "KAP", subject: "ENG" });
  assert.deepEqual(
    readSavedCourseBrowseState(),
    { ...DEFAULT_COURSE_BROWSE_STATE, termCode: "202710", campusCode: "KAP", subject: "ENG" }
  );
  saveCourseBrowseState(browsed);
  rememberCourseBrowseContext({ termCode: "202730", campusCode: "MAN", subject: "ICS" });
  assert.equal(readSavedCourseBrowseState().subject, "MATH");
});

test("blocked or broken storage never throws", () => {
  globalThis.window = { get sessionStorage() { throw new Error("blocked"); } };
  assert.doesNotThrow(() => saveCourseBrowseState(browsed));
  assert.equal(readSavedCourseBrowseState(), null);
  assert.deepEqual(initialCourseBrowseState(""), DEFAULT_COURSE_BROWSE_STATE);
  globalThis.window = { sessionStorage: { getItem: () => { throw new Error("broken"); }, setItem: () => { throw new Error("full"); } } };
  assert.doesNotThrow(() => saveCourseBrowseState(browsed));
  assert.equal(readSavedCourseBrowseState(), null);
  assert.equal(COURSE_BROWSE_STORAGE_KEY, "class-detective:course-browse");
});
