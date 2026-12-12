import type { TranscriptCourse } from "../scripts/transcript-converter.mjs";

export const academicStatuses = {
  passed: { label: "Passed", color: "bg-[#e4f3e6] text-[#215735]" },
  failed: { label: "Failed", color: "bg-red-50 text-red-800" },
  withdrawn: { label: "Withdrawn", color: "bg-slate-100 text-slate-700" },
  incomplete: { label: "Incomplete", color: "bg-amber-50 text-amber-900" },
  in_progress: { label: "In progress", color: "bg-amber-50 text-amber-900" },
  audit: { label: "Audit", color: "bg-slate-100 text-slate-700" },
  pending: { label: "Grade pending", color: "bg-amber-50 text-amber-900" },
  unknown: { label: "Needs review", color: "bg-slate-100 text-slate-700" },
} as const;

export type AcademicStatus = keyof typeof academicStatuses;
type GradeRecord = Pick<TranscriptCourse, "grade" | "status">;
type CourseIdentity = Pick<TranscriptCourse, "subject" | "courseNumber" | "level">;

export function academicStatus(course: GradeRecord): AcademicStatus {
  const grade = course.grade?.trim().toUpperCase() ?? "";
  if (grade === "***" || (!grade && course.status === "in_progress")) return "in_progress";
  if (/^[A-D][+-]?$/.test(grade) || ["CR", "P", "S", "CE"].includes(grade)) return "passed";
  if (["F", "F+", "F-", "NC", "NP", "U"].includes(grade)) return "failed";
  if (["W", "WP", "WF"].includes(grade)) return "withdrawn";
  if (/^I(?:\s*[/ -]?\s*(?:[A-F][+-]?|CR|NC|P|NP|S|U))?$/.test(grade)) return "incomplete";
  if (["L", "AU", "AUD"].includes(grade)) return "audit";
  if (["RD", "N"].includes(grade)) return "pending";
  return "unknown";
}

export function academicCourseKey(course: CourseIdentity): string {
  const number = course.courseNumber.trim().toUpperCase();
  const code = course.level.trim().toLowerCase() !== "transfer" && /^\d{3}[A-Z]?0$/.test(number) ? number.slice(0, -1) : number;
  return `${course.subject.trim().toUpperCase()} ${code}`;
}

export function academicTermOrder(term: string): number {
  const match = /^(Spring|Summer|Fall|Winter)\s+(\d{4})(?:\/\d{4})?$/i.exec(term.trim());
  return match ? Number(match[2]) * 4 + ["spring", "summer", "fall", "winter"].indexOf(match[1].toLowerCase()) : -1;
}

export function uniquePassedCourses<T extends GradeRecord & CourseIdentity & { term: string }>(courses: readonly T[]): T[] {
  const passed = new Map<string, T>();
  for (const course of courses) {
    if (academicStatus(course) !== "passed") continue;
    const key = academicCourseKey(course);
    const previous = passed.get(key);
    if (!previous || academicTermOrder(course.term) > academicTermOrder(previous.term)) passed.set(key, course);
  }
  return [...passed.values()].sort((a, b) => academicTermOrder(b.term) - academicTermOrder(a.term));
}

export function academicCounts(courses: readonly TranscriptCourse[]) {
  const counts: Record<AcademicStatus, number> = { passed: 0, failed: 0, withdrawn: 0, incomplete: 0, in_progress: 0, audit: 0, pending: 0, unknown: 0 };
  for (const course of courses) counts[academicStatus(course)]++;
  return {
    total: courses.length,
    completed: uniquePassedCourses(courses).length,
    inProgress: counts.in_progress,
    credits: Number(courses.reduce((sum, course) => sum + course.credits, 0).toFixed(2)),
    counts,
  };
}
