import { parseCourseKey } from "./courseInfo";

export type PlannerTarget = { term: "Spring" | "Summer" | "Fall"; year: number; course?: string };

export function parsePlannerTarget(termCode: unknown, courseCode?: unknown): PlannerTarget | null {
  if (typeof termCode !== "string") return null;
  const match = /^(\d{4})(10|30|40)$/.exec(termCode);
  if (!match) return null;
  const year = Number(match[1]) - (match[2] === "10" ? 1 : 0);
  if (year < 1900 || year > 9998) return null;
  const term = match[2] === "10" ? "Fall" : match[2] === "30" ? "Spring" : "Summer";
  const course = typeof courseCode === "string" ? parseCourseKey(courseCode) : null;
  return { term, year, ...(course ? { course: `${course.subject} ${course.courseNumber}` } : {}) };
}

export function plannerCourseHref(code: string, termCode: string, campusCode: string): string | null {
  if (campusCode !== "MAN" || !parsePlannerTarget(termCode, code)?.course) return null;
  return `/planner?${new URLSearchParams({ termCode, course: code })}`;
}
