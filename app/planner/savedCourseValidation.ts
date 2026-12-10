import type { CourseSearchResult } from "./courseData";
import type { Meeting, PlannedCourse } from "./types";

export type SavedCourseStatus = "current" | "changed" | "missing" | "unverified" | "available";
export type SavedCourseCheck = { status: SavedCourseStatus; changes?: string[] };

const clean = (value: string | undefined) => (value ?? "").trim().replace(/\s+/g, " ");
const meetingFields: (keyof Meeting)[] = ["days", "startTime", "endTime", "startDate", "endDate", "building", "room", "meetingType"];
const meetingKeys = (meetings: Meeting[]) => [...new Set(meetings.map((meeting) => JSON.stringify(meetingFields.map((field) => clean(meeting[field])))))].sort();
const instructorKeys = (instructors: string[]) => [...new Set(instructors.map(clean))].sort();

/** Never treat stale, partial, malformed or failed requests as evidence of removal. */
export function checkSavedCourse(course: PlannedCourse, result: CourseSearchResult | null | undefined, expectedTerm: string): SavedCourseCheck {
  if (!result?.completeLive || result.cachedAt || course.termCode !== expectedTerm) return { status: "unverified" };
  const matching = result.courses.filter((section) => section.code === course.code && section.termCode === expectedTerm);
  if (course.status === "provisional") return { status: matching.length ? "available" : "missing" };
  const section = matching.find((item) => item.crn === course.crn);
  if (!section) return { status: "missing" };
  // Unknown credits or missing titles cannot reliably confirm a section's details.
  if (section.credits === null || !section.name.trim()) return { status: "unverified" };
  const changes: string[] = [];
  if (clean(section.section) !== clean(course.section)) changes.push("section number");
  if (clean(section.name) !== clean(course.name)) changes.push("title");
  if (section.credits !== course.credits) changes.push("credits");
  if (JSON.stringify(instructorKeys(section.instructors)) !== JSON.stringify(instructorKeys(course.instructors))) changes.push("instructors");
  if (JSON.stringify(meetingKeys(section.meetings)) !== JSON.stringify(meetingKeys(course.meetings))) changes.push("meeting times or locations");
  const description = matching.find((item) => item.description?.trim())?.description ?? section.description;
  if (clean(description) !== clean(course.description)) changes.push("description or prerequisites");
  return changes.length ? { status: "changed", changes } : { status: "current" };
}
