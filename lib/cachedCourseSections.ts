import { assertCourseDataOnline } from "./courseDataOffline";
import { retrieveCourseSectionSnapshot, type RetrievedSection } from "./retrieveCourseSections";
import { loadWithFallback, withoutEnrollment, type SnapshotResult } from "./courseSnapshot";
import { courseSnapshotStore } from "./courseSnapshotStore";
import { isCourseQuery, sectionSnapshotKey } from "./courseQuery";
import type { CourseQuery } from "./uhCourseData";

function isSectionList(value: unknown): value is RetrievedSection[] {
  return Array.isArray(value) && value.every((section) => section && typeof section === "object"
    && ["subject", "courseNumber", "crn", "section", "title", "description"].every((key) => typeof section[key] === "string")
    && ["attributes", "instructors", "meetings"].every((key) => Array.isArray(section[key])));
}

const store = courseSnapshotStore(isSectionList);
const pending = new Map<string, Promise<SnapshotResult<RetrievedSection[]>>>();

export async function getCachedCourseSections(query: CourseQuery): Promise<SnapshotResult<RetrievedSection[]>> {
  if (!isCourseQuery(query)) throw new Error("Invalid course query.");
  const key = sectionSnapshotKey(query);
  const existing = pending.get(key);
  if (existing) return existing;
  const request = loadWithFallback(key, async () => {
    assertCourseDataOnline(query.termCode);
    const result = await retrieveCourseSectionSnapshot(query);
    if (!isSectionList(result.data) || result.data.some((section) => !section.crn || !section.subject || !section.courseNumber)) {
      throw new Error("UH returned incomplete section identifiers.");
    }
    return result;
  }, store).then((result) => result.cachedAt ? { ...result, data: withoutEnrollment(result.data) } : result);
  pending.set(key, request);
  try {
    return await request;
  } finally {
    pending.delete(key);
  }
}
