import { readFile } from "node:fs/promises";
import { normalizeCourseNumber } from "./courseInfo";
import { fetchUhRecords, fetchSectionCounts, selectSections, getCrn as crnOf, getString as text, type ApiRecord } from "./uhCourseData";

/** One course offered in a term, with the description its prerequisites are read from. */
export type CatalogCourse = {
  subject: string;
  courseNumber: string;
  title: string;
  description: string;
};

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

export async function fetchFromSis(termCode: string, subjectCode: string, campusCode: string): Promise<CatalogCourse[]> {
  const query = { termCode, subjectCode, campusCode };
  const [counts, courses, descriptions] = await Promise.all([
    fetchSectionCounts(query),
    fetchUhRecords("courses", query),
    fetchUhRecords("course-desc", query),
  ]);
  const base = counts?.length ? [] : await fetchUhRecords("base-section", query);
  const { sections } = selectSections(counts, base, courses);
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
