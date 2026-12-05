import type { EligibilityHistory } from "./eligibilityService";
import type { TranscriptCourse } from "./eligibilityChecker";

/** Loads the courses from a student's saved transcript, or null if none is saved. */
export type SavedCoursesLoader = (userId: string) => Promise<TranscriptCourse[] | null>;

const previewCourses: TranscriptCourse[] = [
  { subject: "ICS", courseNumber: "111", grade: "A", status: "completed" },
  { subject: "ICS", courseNumber: "141", grade: "B+", status: "completed" },
  { subject: "ICS", courseNumber: "211", grade: "B", status: "completed" },
  { subject: "ICS", courseNumber: "241", grade: null, status: "in_progress" },
  { subject: "MATH", courseNumber: "140", grade: "A-", status: "completed" },
  { subject: "MATH", courseNumber: "241", grade: "B", status: "completed" },
];

/**
 * Courses from the transcript saved to the student's profile. Without a saved
 * transcript, development builds fall back to sample courses so eligibility
 * can be previewed. The loader is passed in so this file stays free of
 * database code (scripts/eligibility.test.mjs compiles it on its own).
 */
export async function getEligibilityHistory(userId: string, loadSavedCourses: SavedCoursesLoader = async () => null): Promise<EligibilityHistory> {
  if (!userId) return { source: "unavailable" };

  const saved = await loadSavedCourses(userId);
  if (saved) {
    return {
      source: "account",
      courses: saved.map(({ subject, courseNumber, grade, status }) => ({ subject, courseNumber, grade, status })),
    };
  }

  if (process.env.NODE_ENV !== "development") return { source: "unavailable" };
  return { source: "preview", courses: previewCourses.map((course) => ({ ...course })) };
}
