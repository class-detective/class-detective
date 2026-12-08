import { readFile } from "node:fs/promises";
import { normalizeCourseNumber } from "./courseInfo";

/** One course offered in a term, with the description its prerequisites are read from. */
export type CatalogCourse = {
  subject: string;
  courseNumber: string;
  title: string;
  description: string;
};

type ApiRecord = Record<string, unknown>;

const TERM_CODE = /^\d{4}(?:10|30|40)$/;
const SUBJECT_CODE = /^[A-Z]{2,5}$/;
const CACHE_MS = 15 * 60 * 1000;
const cache = new Map<string, { expires: number; courses: Promise<CatalogCourse[]> }>();

export function isTermCode(value: string): boolean {
  return TERM_CODE.test(value);
}

export function isSubjectCode(value: string): boolean {
  return SUBJECT_CODE.test(value);
}

function records(data: unknown): ApiRecord[] {
  if (Array.isArray(data)) return data.filter((item): item is ApiRecord => typeof item === "object" && item !== null);
  return typeof data === "object" && data !== null ? [data as ApiRecord] : [];
}

function text(record: ApiRecord, ...keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return "";
}

const crnOf = (record: ApiRecord) => text(record, "crn", "ssbsectCrn", "ssbsectCrn1");

/** Groups section records into one entry per course (sections of the same course share a description). */
export function toCatalog(sections: ApiRecord[], courses: ApiRecord[], descriptions: ApiRecord[]): CatalogCourse[] {
  const titles = new Map(courses.map((record) => [crnOf(record), text(record, "title")]));
  const texts = new Map(descriptions.map((record) => [crnOf(record), text(record, "textNarrative")]));
  const catalog = new Map<string, CatalogCourse>();
  for (const section of sections) {
    const crn = crnOf(section);
    const subject = text(section, "subjCode", "ssbsectSubjCode").toUpperCase();
    const courseNumber = normalizeCourseNumber(text(section, "crseNumb", "ssbsectCrseNumb"));
    if (!subject || !courseNumber) continue;
    const key = `${subject} ${courseNumber}`;
    const existing = catalog.get(key);
    const title = titles.get(crn) ?? "";
    const description = texts.get(crn) ?? "";
    if (!existing) catalog.set(key, { subject, courseNumber, title, description });
    else {
      existing.title ||= title;
      existing.description ||= description;
    }
  }
  return [...catalog.values()];
}

async function fetchFromSis(termCode: string, subjectCode: string, campusCode: string): Promise<CatalogCourse[]> {
  const headers = {
    Accept: "*/*",
    Referer: `https://www.sis.hawaii.edu:9350/crseavail/${termCode}/${campusCode}/${subjectCode}`,
    "X-Recaptcha-Token": "undefined",
  };
  const [sections, courses, descriptions] = await Promise.all(["section-counts", "courses", "course-desc"].map(async (endpoint) => {
    const url = new URL(`https://www.sis.hawaii.edu:9350/crseavail/api/${endpoint}`);
    url.searchParams.set("termCode", termCode);
    url.searchParams.set("subjectCode", subjectCode);
    url.searchParams.set("campusCode", campusCode);
    const response = await fetch(url, { headers, cache: "no-store" });
    if (!response.ok) throw new Error(`${endpoint} failed with status ${response.status}`);
    return records(await response.json());
  }));
  return toCatalog(sections, courses, descriptions);
}

/**
 * Fixed course data for automated tests. Playwright's browser mocks cannot reach
 * server-side requests, so the test server sets COURSE_CATALOG_FIXTURE to a JSON
 * file of CatalogCourse objects (optionally with termCode/subjectCode filters).
 */
async function readFixture(path: string, termCode: string, subjectCode: string): Promise<CatalogCourse[]> {
  const entries = JSON.parse(await readFile(path, "utf8")) as (CatalogCourse & { termCode?: string })[];
  return entries
    .filter((entry) => entry.subject === subjectCode && (!entry.termCode || entry.termCode === termCode))
    .map(({ subject, courseNumber, title, description }) => ({ subject, courseNumber: normalizeCourseNumber(courseNumber), title, description }));
}

/** Courses offered at a campus for a term and subject, read on the server so the descriptions can be trusted. */
export function getCourseCatalog(termCode: string, subjectCode: string, campusCode = "MAN"): Promise<CatalogCourse[]> {
  if (!isTermCode(termCode) || !isSubjectCode(subjectCode)) return Promise.reject(new Error("Choose a valid term and subject."));
  const fixture = process.env.COURSE_CATALOG_FIXTURE;
  if (fixture) return readFixture(fixture, termCode, subjectCode);

  const key = `${termCode}:${campusCode}:${subjectCode}`;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.courses;
  const courses = fetchFromSis(termCode, subjectCode, campusCode);
  cache.set(key, { expires: Date.now() + CACHE_MS, courses });
  courses.catch(() => cache.delete(key));
  return courses;
}
