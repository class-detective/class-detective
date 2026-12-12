import { getPrismaClient } from "./prisma";
import { isSemesterPlanList } from "../app/planner/planValidation";
import { courseTermLabel } from "./courseInfo";
import { friendSharingFlags, matchingPlannedSection } from "./courseFriendMatching";
import { getCourseCatalog } from "./cachedCourseCatalog";
import { getSavedTranscript } from "./transcripts";
import { findSharedEligibleCourses } from "./sharedEligibility";

/** Read only accepted relationships belonging to the authenticated viewer. */
async function acceptedFriends(viewerId: string, termCode: string) {
  const rows = await getPrismaClient().friendship.findMany({
    where: { status: "ACCEPTED", OR: [{ requesterId: viewerId }, { recipientId: viewerId }] },
    select: {
      requesterId: true,
      requester: { select: { id: true, fullName: true } },
      recipient: { select: { id: true, fullName: true } },
      planShares: { where: { semester: courseTermLabel(termCode) }, select: { ownerId: true } },
      eligibilityShares: { select: { ownerId: true } },
    },
  });
  return rows.map((row) => {
    const other = row.requesterId === viewerId ? row.recipient : row.requester;
    return {
      id: other.id, name: other.fullName ?? "Student",
      planShared: row.planShares.some((share) => share.ownerId === other.id),
      mutualEligibility: friendSharingFlags(viewerId, other.id, row.eligibilityShares),
    };
  });
}

export async function getCoursePlanFriends(viewerId: string, termCode: string, subject: string, courseNumber: string) {
  const friends = await acceptedFriends(viewerId, termCode);
  const shared = friends.filter((friend) => friend.planShared);
  const records = shared.length ? await getPrismaClient().coursePlan.findMany({ where: { userId: { in: shared.map((friend) => friend.id) } }, select: { userId: true, semesters: true } }) : [];
  const plans = new Map(records.map((record) => [record.userId, record.semesters]));
  // Recheck access after the plan query so a revoked share cannot be returned from a stale lookup.
  const current = shared.length ? await acceptedFriends(viewerId, termCode) : friends;
  const authorized = new Set(current.filter((friend) => friend.planShared).map((friend) => friend.id));
  return {
    friends: shared.flatMap(({ id, name }) => {
      const semesters = plans.get(id);
      if (!authorized.has(id) || !isSemesterPlanList(semesters)) return [];
      const match = matchingPlannedSection(semesters, termCode, subject, courseNumber);
      return match ? [{ id, name, ...match }] : [];
    }),
    canCheckEligibility: current.some((friend) => friend.mutualEligibility),
    eligibilityFriendIds: current.filter((friend) => friend.mutualEligibility).map((friend) => friend.id),
  };
}

export async function getCourseEligibilityFriends(viewerId: string, termCode: string, subject: string, courseNumber: string) {
  const initial = await acceptedFriends(viewerId, termCode);
  if (!initial.some((friend) => friend.mutualEligibility)) return { friends: [], cachedAt: null };
  const mine = await getSavedTranscript(viewerId);
  if (!mine) return { friends: [], cachedAt: null };
  // One catalog lookup for all friends, never accept a client-supplied prerequisite description.
  const catalog = await getCourseCatalog(termCode, subject);
  const course = catalog.courses.find((entry) => entry.subject === subject && entry.courseNumber === courseNumber);
  if (!course) return { friends: [], cachedAt: catalog.cachedAt };
  const current = (await acceptedFriends(viewerId, termCode)).filter((friend) => friend.mutualEligibility);
  const matches: { id: string; name: string; status: "eligible" | "after_current" }[] = [];
  // Do not fan out unbounded parallel requests or read transcripts from non-consenting friends.
  for (const { id, name } of current) {
    const theirs = await getSavedTranscript(id);
    if (!theirs) continue;
    const result = findSharedEligibleCourses([course], mine.transcript.courses, theirs.transcript.courses)[0];
    if (result) matches.push({ id, name, status: result.status });
  }
  const authorized = new Set((await acceptedFriends(viewerId, termCode)).filter((friend) => friend.mutualEligibility).map((friend) => friend.id));
  return { friends: matches.filter((friend) => authorized.has(friend.id)), cachedAt: catalog.cachedAt };
}
