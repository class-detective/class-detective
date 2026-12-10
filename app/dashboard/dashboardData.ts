import { academicCourseKey, academicStatus, uniquePassedCourses } from "../../lib/academicGrades";
import type { TranscriptCourse } from "../../scripts/transcript-converter.mjs";
import type { Student } from "../friends/friendData";
import type { SemesterPlan } from "../planner/types";
import { isSemesterPlanList } from "../planner/planValidation";

export type CompletedCourse = {
  code: string;
  name: string;
  term: string;
  transfer?: boolean;
};

export type AcademicSummary = {
  hasTranscript: boolean;
  completedCourses: CompletedCourse[];
  inProgressCount: number;
};

export type FriendsSummary = {
  friends: Student[];
  incomingCount: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readAcademicSummary(value: unknown): AcademicSummary {
  if (!isRecord(value) || !("transcript" in value)) throw new Error("Invalid transcript response.");
  if (value.transcript === null) return { hasTranscript: false, completedCourses: [], inProgressCount: 0 };
  const saved = value.transcript;
  if (!isRecord(saved) || !isRecord(saved.transcript) || !Array.isArray(saved.transcript.courses)) {
    throw new Error("Invalid transcript courses.");
  }
  const courses: Pick<TranscriptCourse, "subject" | "courseNumber" | "title" | "term" | "grade" | "status" | "level">[] = [];
  for (const course of saved.transcript.courses) {
    if (!isRecord(course) || typeof course.subject !== "string" || typeof course.courseNumber !== "string" ||
      typeof course.title !== "string" || typeof course.term !== "string" ||
      (course.grade !== null && typeof course.grade !== "string") ||
      (course.status !== "completed" && course.status !== "in_progress")) {
      throw new Error("Invalid transcript course.");
    }
    courses.push({ subject: course.subject, courseNumber: course.courseNumber, title: course.title, term: course.term,
      grade: course.grade, status: course.status, level: typeof course.level === "string" ? course.level : "" });
  }
  const inProgressCount = courses.filter(course => academicStatus(course) === "in_progress").length;
  const completedCourses = uniquePassedCourses(courses).map(course => ({
    code: academicCourseKey(course), name: course.title, term: course.term,
    ...(course.level.trim().toLowerCase() === "transfer" ? { transfer: true } : {}),
  }));
  return { hasTranscript: true, completedCourses, inProgressCount };
}

function isStudent(value: unknown): value is Student {
  return isRecord(value) && typeof value.id === "string" && typeof value.name === "string" && typeof value.major === "string";
}

export function readFriendsSummary(value: unknown): FriendsSummary {
  if (!isRecord(value) || !Array.isArray(value.friends) || !value.friends.every(isStudent) ||
    !Array.isArray(value.incoming) || !value.incoming.every(isStudent)) {
    throw new Error("Invalid friends response.");
  }
  return { friends: value.friends.map(({ id, name, major }) => ({ id, name, major })), incomingCount: value.incoming.length };
}

export function readSavedPlans(value: unknown): SemesterPlan[] {
  if (!isRecord(value) || !isSemesterPlanList(value.semesters)) throw new Error("Invalid planner response.");
  const seasons = ["Spring", "Summer", "Fall"];
  return [...value.semesters].sort((a, b) => a.year - b.year || seasons.indexOf(a.term) - seasons.indexOf(b.term));
}
