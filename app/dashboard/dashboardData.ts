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

function termOrder(term: string): number {
  const match = /^(Spring|Summer|Fall|Winter)\s+(\d{4})(?:\/\d{4})?$/i.exec(term.trim());
  if (!match) return -1;
  return Number(match[2]) * 4 + ["spring", "summer", "fall", "winter"].indexOf(match[1].toLowerCase());
}

export function readAcademicSummary(value: unknown): AcademicSummary {
  if (!isRecord(value) || !("transcript" in value)) throw new Error("Invalid transcript response.");
  if (value.transcript === null) return { hasTranscript: false, completedCourses: [], inProgressCount: 0 };
  const saved = value.transcript;
  if (!isRecord(saved) || !isRecord(saved.transcript) || !Array.isArray(saved.transcript.courses)) {
    throw new Error("Invalid transcript courses.");
  }
  const completedCourses: CompletedCourse[] = [];
  let inProgressCount = 0;
  for (const course of saved.transcript.courses) {
    if (!isRecord(course) || typeof course.subject !== "string" || typeof course.courseNumber !== "string" ||
      typeof course.title !== "string" || typeof course.term !== "string" ||
      (course.status !== "completed" && course.status !== "in_progress")) {
      throw new Error("Invalid transcript course.");
    }
    if (course.status === "in_progress") {
      inProgressCount++;
    } else {
      completedCourses.push({ code: `${course.subject} ${course.courseNumber}`, name: course.title, term: course.term, ...(typeof course.level === "string" && course.level.trim().toLowerCase() === "transfer" ? { transfer: true } : {}) });
    }
  }
  completedCourses.sort((a, b) => termOrder(b.term) - termOrder(a.term));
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
