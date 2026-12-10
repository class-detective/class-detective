import { courseHref, parseCourseKey } from "../../lib/courseInfo";
import type { TranscriptCourse } from "../../scripts/transcript-converter.mjs";

export type AcademicCourse = TranscriptCourse;
export type HistoryFilter = "all" | "completed" | "in_progress";

const seasons = ["spring", "summer", "fall", "winter"];

function termOrder(term: string): number | null {
  const match = /^(Spring|Summer|Fall|Winter)\s+(\d{4})(?:\/\d{4})?$/i.exec(term.trim());
  return match ? Number(match[2]) * 4 + seasons.indexOf(match[1].toLowerCase()) : null;
}

export function groupCourses(courses: AcademicCourse[]) {
  const groups = new Map<string, AcademicCourse[]>();
  for (const course of courses) {
    const term = course.term.trim();
    const group = groups.get(term);
    if (group) group.push(course);
    else groups.set(term, [course]);
  }

  return Array.from(groups, ([term, courses]) => ({ term, courses })).sort((a, b) => {
    const first = termOrder(a.term);
    const second = termOrder(b.term);
    if (first === null) return second === null ? a.term.localeCompare(b.term) : 1;
    if (second === null) return -1;
    return second - first || a.term.localeCompare(b.term);
  });
}

export function summarizeCourses(courses: AcademicCourse[]) {
  const completed = courses.filter((course) => course.status === "completed").length;
  return {
    total: courses.length,
    completed,
    inProgress: courses.length - completed,
    credits: Number(courses.reduce((sum, course) => sum + course.credits, 0).toFixed(2)),
  };
}

export function filterCourses(courses: AcademicCourse[], search: string, status: HistoryFilter) {
  const query = search.trim().toLowerCase();
  return courses.filter((course) => {
    if (status !== "all" && course.status !== status) return false;
    const text = `${course.subject} ${course.courseNumber} ${course.title}`.toLowerCase();
    const code = `${course.subject}${course.courseNumber}`.toLowerCase();
    const compactQuery = query.replace(/[\s-]+/g, "");
    return !query || query.split(/\s+/).every((part) => text.includes(part)) || (compactQuery !== "" && code.includes(compactQuery));
  });
}

/** The transcript does not identify a campus. Link to the default catalog as a reference, not a historical offering. */
export function academicCourseHref(course: AcademicCourse): string | null {
  if (course.level.trim().toLowerCase() === "transfer") return null;
  const key = parseCourseKey(`${course.subject.trim()} ${course.courseNumber.trim()}`);
  return key ? courseHref(key.subject, key.courseNumber) : null;
}
