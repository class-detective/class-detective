import type { Meeting, PlannedCourse, SemesterPlan, Term } from "./types";

const terms: Term[] = ["Spring", "Summer", "Fall"];
export const MAX_SEMESTERS = 30;
export const MAX_COURSES_PER_SEMESTER = 40;
const MAX_MEETINGS_PER_COURSE = 20;
export const MAX_PLAN_BODY_LENGTH = 1_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown, maxLength = 5000): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

function isMeeting(value: unknown): value is Meeting {
  return (
    isRecord(value) &&
    isString(value.days, 40) &&
    isString(value.startTime, 40) &&
    isString(value.endTime, 40) &&
    isString(value.startDate, 40) &&
    isString(value.endDate, 40) &&
    isString(value.building, 200) &&
    isString(value.room, 100) &&
    isString(value.meetingType, 100)
  );
}

function isPlannedCourse(value: unknown): value is PlannedCourse {
  if (
    !isRecord(value) ||
    (value.status !== "scheduled" && value.status !== "provisional") ||
    !isString(value.termCode, 10) ||
    !isString(value.code, 40) ||
    !isString(value.name, 500) ||
    (value.description !== undefined && !isString(value.description)) ||
    typeof value.credits !== "number" ||
    !Number.isFinite(value.credits) ||
    value.credits < 0 ||
    value.credits > 30 ||
    (value.colorIndex !== undefined &&
      (typeof value.colorIndex !== "number" ||
        !Number.isInteger(value.colorIndex) ||
        value.colorIndex < 0 ||
        value.colorIndex > 7)) ||
    !Array.isArray(value.instructors) ||
    value.instructors.length > 20 ||
    !value.instructors.every((instructor) => isString(instructor, 300)) ||
    !Array.isArray(value.meetings) ||
    value.meetings.length > MAX_MEETINGS_PER_COURSE ||
    !value.meetings.every(isMeeting)
  ) {
    return false;
  }

  if (value.status === "scheduled") {
    return (
      isString(value.crn, 40) &&
      isString(value.section, 100) &&
      (value.referenceTermCode === undefined || value.referenceTermCode === null)
    );
  }

  return (
    isString(value.referenceTermCode, 10) &&
    value.crn === null &&
    value.section === null &&
    value.instructors.length === 0 &&
    value.meetings.length === 0
  );
}

export function isSemesterPlanList(value: unknown): value is SemesterPlan[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_SEMESTERS &&
    value.every(
      (semester) =>
        isRecord(semester) &&
        terms.some((term) => term === semester.term) &&
        typeof semester.year === "number" &&
        Number.isInteger(semester.year) &&
        semester.year >= 2000 &&
        semester.year <= 9999 &&
        Array.isArray(semester.courses) &&
        semester.courses.length <= MAX_COURSES_PER_SEMESTER &&
        semester.courses.every(isPlannedCourse)
    )
  );
}

export function getPlanValidationError(semesters: SemesterPlan[]): string {
  if (semesters.length > MAX_SEMESTERS) {
    return `A course plan can contain up to ${MAX_SEMESTERS} semesters.`;
  }

  if (semesters.some((semester) => semester.courses.length > MAX_COURSES_PER_SEMESTER)) {
    return `A semester can contain up to ${MAX_COURSES_PER_SEMESTER} courses.`;
  }

  if (!isSemesterPlanList(semesters)) {
    return "This change contains course plan data that cannot be saved.";
  }

  if (JSON.stringify({ semesters }).length > MAX_PLAN_BODY_LENGTH) {
    return "Your course plan is too large to save. Remove some courses or semesters before making this change.";
  }

  return "";
}
