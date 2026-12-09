import type { CourseQuery } from "./uhCourseData";

const campuses = new Set(["HAW", "HON", "KAP", "KAU", "LEE", "HIL", "MAN", "MAU", "WOA", "WIN"]);

export function isCatalogLocation(termCode: string, campusCode: string): boolean {
  return /^\d{4}(?:10|13|30|33|40|43)$/.test(termCode) && campuses.has(campusCode);
}

export function isCourseQuery(query: CourseQuery): boolean {
  return isCatalogLocation(query.termCode, query.campusCode) && /^[A-Z][A-Z0-9]{0,9}$/.test(query.subjectCode);
}

export function sectionSnapshotKey(query: CourseQuery): string {
  return `sections:v1:${query.termCode}:${query.campusCode}:${query.subjectCode}`;
}

export function subjectSnapshotKey(termCode: string, campusCode: string): string {
  return `subjects:v1:${termCode}:${campusCode}`;
}
