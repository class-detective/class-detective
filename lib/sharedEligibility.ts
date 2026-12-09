import type { TranscriptCourse } from "./eligibilityChecker";
import { evaluateCourseEligibility, type EligibilityStatus } from "./eligibilityService";

export type SharedCourseInput = {
  subject: string;
  courseNumber: string;
  title: string;
  description: string;
};

/** A course both friends can take. "after_current" means at least one of them first has to finish a course in progress. */
export type SharedEligibleCourse = {
  subject: string;
  courseNumber: string;
  title: string;
  status: "eligible" | "after_current";
};

const ELIGIBLE = new Set<EligibilityStatus>(["eligible"]);
const AFTER_CURRENT = new Set<EligibilityStatus>(["eligible", "projected"]);

/**
 * Courses both students are eligible for. Courses either student already
 * completed, or that need review or approval, are left out. Only the course and
 * a combined status are returned, so neither student's history is revealed.
 */
export function findSharedEligibleCourses(
  courses: readonly SharedCourseInput[],
  firstHistory: readonly TranscriptCourse[],
  secondHistory: readonly TranscriptCourse[],
): SharedEligibleCourse[] {
  const first = { source: "account" as const, courses: [...firstHistory] };
  const second = { source: "account" as const, courses: [...secondHistory] };
  const shared: SharedEligibleCourse[] = [];
  for (const course of courses) {
    const input = { subject: course.subject, courseNumber: course.courseNumber, description: course.description };
    const a = evaluateCourseEligibility(input, first).status;
    const b = evaluateCourseEligibility(input, second).status;
    if (!AFTER_CURRENT.has(a) || !AFTER_CURRENT.has(b)) continue;
    shared.push({
      subject: course.subject,
      courseNumber: course.courseNumber,
      title: course.title,
      status: ELIGIBLE.has(a) && ELIGIBLE.has(b) ? "eligible" : "after_current",
    });
  }
  return shared.sort((x, y) => `${x.subject} ${x.courseNumber}`.localeCompare(`${y.subject} ${y.courseNumber}`, "en", { numeric: true }));
}
