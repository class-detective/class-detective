import { normalizeCourseNumber } from "../../lib/courseInfo";
import { cachedAtFromHeaders } from "../../lib/courseSnapshot";
import type { CourseResult } from "./courseData";

const subjectPattern = /^[A-Z][A-Z0-9]{0,9}$/;
const fullCodePattern = /^([A-Z][A-Z0-9]{0,9})[\s-]+(\d+[A-Z0-9]*)$|^([A-Z]{1,10})(\d+[A-Z0-9]*)$/;

export function plannerSearch(department: string, value: string, exact = false) {
  const subject = department.trim().toUpperCase();
  const query = value.trim().toUpperCase().replace(/\s+/g, " ");
  const fullCode = fullCodePattern.exec(query);
  const codeSubject = fullCode ? fullCode[1] ?? fullCode[3] : undefined;
  const codeNumber = fullCode ? normalizeCourseNumber(fullCode[2] ?? fullCode[4]) : undefined;
  if (exact) return codeSubject && codeNumber ? { subject: codeSubject, number: codeNumber, title: "", exact: true } : null;
  // A pasted full course code still works without selecting a department.
  if (!subjectPattern.test(subject)) return codeSubject && codeNumber ? { subject: codeSubject, number: codeNumber, title: "", exact: false } : null;
  if (codeSubject === subject) return { subject, number: codeNumber, title: "", exact: false };
  if (/^(?:\d{1,3}|\d{3}[A-Z]?\d?)$/.test(query)) return { subject, number: normalizeCourseNumber(query), title: "", exact: false };
  return { subject, number: undefined, title: query, exact: false };
}

export function matchingPlannerSections(courses: CourseResult[], search: NonNullable<ReturnType<typeof plannerSearch>>) {
  const department = courses.filter((course) => course.code.startsWith(`${search.subject} `));
  if (search.number) {
    const code = `${search.subject} ${search.number}`;
    return department.filter((course) => search.exact ? course.code === code : course.code.startsWith(code));
  }
  if (!search.title) return department;
  // Return every section of a matched course, even if a section has a missing title.
  const matchingCodes = new Set(department.filter((course) => `${course.code} ${course.name}`.toUpperCase().replace(/\s+/g, " ").includes(search.title)).map((course) => course.code));
  return department.filter((course) => matchingCodes.has(course.code));
}

type Subjects = { codes: string[]; cachedAt: string | null; partial?: boolean };
const subjectCache = new Map<string, { data: Subjects; expires: number }>();
const pendingSubjects = new Map<string, Promise<Subjects>>();

export async function fetchPlannerSubjects(term: string): Promise<Subjects> {
  const now = Date.now();
  for (const [key, entry] of subjectCache) if (entry.expires <= now) subjectCache.delete(key);
  const cached = subjectCache.get(term);
  if (cached) return cached.data;
  const pending = pendingSubjects.get(term);
  if (pending) return pending;
  const request = (async () => {
    const response = await fetch(`/api/subjects?${new URLSearchParams({ termCode: term, campusCode: "MAN" })}`, { cache: "no-store", signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error("Departments unavailable.");
    const data: unknown = await response.json();
    if (!Array.isArray(data) || !data.every((code) => typeof code === "string" && subjectPattern.test(code))) throw new Error("Invalid department response.");
    const codes = [...new Set<string>(data)].sort();
    if (!codes.length) throw new Error("No departments returned.");
    const result = { codes, cachedAt: cachedAtFromHeaders(response.headers), ...(response.headers.get("X-Course-Data-Completeness") === "partial" ? { partial: true } : {}) };
    if (response.headers.get("X-Course-Data-Source") === "live" && response.headers.get("X-Course-Data-Completeness") === "complete") {
      subjectCache.set(term, { data: result, expires: Date.now() + 5 * 60 * 1000 });
    }
    return result;
  })();
  pendingSubjects.set(term, request);
  try { return await request; } finally { pendingSubjects.delete(term); }
}
