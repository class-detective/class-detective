import type { EligibilityHistory } from "./eligibilityService";
import type { TranscriptCourse } from "./eligibilityChecker";

const previewCourses: TranscriptCourse[] = [
  { subject: "ICS", courseNumber: "111", grade: "A", status: "completed" },
  { subject: "ICS", courseNumber: "141", grade: "B+", status: "completed" },
  { subject: "ICS", courseNumber: "211", grade: "B", status: "completed" },
  { subject: "ICS", courseNumber: "241", grade: null, status: "in_progress" },
  { subject: "MATH", courseNumber: "140", grade: "A-", status: "completed" },
  { subject: "MATH", courseNumber: "241", grade: "B", status: "completed" },
];

export async function getEligibilityHistory(userId: string): Promise<EligibilityHistory> {
  if (!userId || process.env.NODE_ENV !== "development") return { source: "unavailable" };
  return { source: "preview", courses: previewCourses.map((course) => ({ ...course })) };
}
