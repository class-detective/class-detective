import { courseTermFromSemester, parseCourseKey } from "./courseInfo";
import type { SemesterPlan } from "../app/planner/types";

/** Planner is Mānoa-only. Match the actual planned semester, not a provisional reference term. */
export function matchingPlannedSection(plans: readonly SemesterPlan[], termCode: string, subject: string, courseNumber: string) {
  for (const plan of plans) {
    if (courseTermFromSemester(`${plan.term} ${plan.year}`) !== termCode) continue;
    for (const course of plan.courses) {
      const key = parseCourseKey(course.code);
      if (course.termCode !== termCode || key?.subject !== subject || key.courseNumber !== courseNumber) continue;
      return course.status === "provisional" ? { provisional: true as const, section: null } : { provisional: false as const, section: course.section };
    }
  }
  return null;
}

export function friendSharingFlags(viewerId: string, friendId: string, shares: readonly { ownerId: string }[]) {
  return shares.some((share) => share.ownerId === viewerId) && shares.some((share) => share.ownerId === friendId);
}
