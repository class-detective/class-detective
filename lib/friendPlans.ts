import { getCoursePlan } from "@/lib/coursePlans";
import { getPrismaClient } from "@/lib/prisma";
import type { SemesterPlan } from "@/app/planner/types";
import { knownPublishedTerms } from "@/app/api/planner/terms/publication";
import type { FriendProfile, FriendPlanSnapshot } from "@/app/friends/[id]/friendPlanService";
import { adaptPlannerPlans, plannerTermCode, type PlannerSemester } from "@/app/friends/[id]/planAdapter";
import { isSemester } from "@/app/friends/[id]/friendPlanService";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function pairKey(firstId: string, secondId: string): string {
  return [firstId, secondId].sort().join(":");
}

function toPlannerSemesters(semesters: SemesterPlan[]): PlannerSemester[] {
  return semesters.map(({ term, year, courses }) => ({
    term,
    year,
    courses: courses.map((course) => ({
      status: course.status,
      termCode: course.termCode,
      ...(course.status === "provisional" ? { referenceTermCode: course.referenceTermCode } : {}),
      crn: course.crn,
      section: course.section,
      code: course.code,
      name: course.name,
      meetings: course.meetings.map(({ days, startTime, endTime, startDate, endDate }) => ({
        days,
        startTime,
        endTime,
        startDate,
        endDate,
      })),
    })),
  }));
}

function toPlans(semesters: SemesterPlan[]) {
  const plannerSemesters = toPlannerSemesters(semesters);
  const termsWithSelectedSections = plannerSemesters
    .filter((semester) => semester.courses.some((course) =>
      course.status === "scheduled" &&
      course.termCode === plannerTermCode(semester) &&
      Boolean(course.crn?.trim())
    ))
    .map(plannerTermCode);
  return adaptPlannerPlans(plannerSemesters, new Set([...knownPublishedTerms, ...termsWithSelectedSections]));
}

export async function getAcceptedFriendship(viewerId: string, friendId: string) {
  if (!UUID_PATTERN.test(viewerId) || !UUID_PATTERN.test(friendId) || viewerId === friendId) return null;
  const friendship = await getPrismaClient().friendship.findUnique({
    where: { pairKey: pairKey(viewerId, friendId) },
    select: { id: true, requesterId: true, recipientId: true, status: true },
  });
  if (friendship?.status !== "ACCEPTED") return null;
  return friendship;
}

function toProfile(user: { id: string; fullName: string | null; major: string | null }): FriendProfile {
  return {
    id: user.id,
    name: user.fullName ?? "Student",
    major: user.major ?? "Major not specified",
  };
}

export async function getFriendProfile(viewerId: string, friendId: string): Promise<FriendProfile | null> {
  if (!await getAcceptedFriendship(viewerId, friendId)) return null;
  const friend = await getPrismaClient().user.findUnique({
    where: { id: friendId },
    select: { id: true, fullName: true, major: true },
  });
  return friend ? toProfile(friend) : null;
}

export async function getFriendPlanSnapshot(viewerId: string, friendId: string): Promise<FriendPlanSnapshot | null> {
  const friendship = await getAcceptedFriendship(viewerId, friendId);
  if (!friendship) return null;

  const prisma = getPrismaClient();
  const [friend, ownSemesters, ownShares, friendShares] = await Promise.all([
    prisma.user.findUnique({
      where: { id: friendId },
      select: { id: true, fullName: true, major: true },
    }),
    getCoursePlan(viewerId),
    prisma.friendPlanShare.findMany({
      where: { friendshipId: friendship.id, ownerId: viewerId },
      select: { semester: true },
    }),
    prisma.friendPlanShare.findMany({
      where: { friendshipId: friendship.id, ownerId: friendId },
      select: { semester: true },
    }),
  ]);
  if (!friend) return null;

  const sharingPermissions = ownShares.map(({ semester }) => semester).filter(isSemester);
  const sharedSemesters = new Set(friendShares.map(({ semester }) => semester).filter(isSemester));
  const ownSemestersValid = new Set(ownSemesters.map(({ term, year }) => `${term} ${year}`));
  const staleSharingPermissions = sharingPermissions.filter((semester) => !ownSemestersValid.has(semester));
  if (staleSharingPermissions.length) {
    await prisma.friendPlanShare.deleteMany({
      where: {
        friendshipId: friendship.id,
        ownerId: viewerId,
        semester: { in: staleSharingPermissions },
      },
    });
  }

  const friendPlans = sharedSemesters.size ? await getCoursePlan(friendId) : [];
  const allFriendPlans = friendPlans.length ? toPlans(friendPlans) : {};
  const validFriendSemesters = new Set(Object.keys(allFriendPlans));
  const staleFriendShares = [...sharedSemesters].filter((semester) => !validFriendSemesters.has(semester));
  if (staleFriendShares.length) {
    await prisma.friendPlanShare.deleteMany({
      where: {
        friendshipId: friendship.id,
        ownerId: friendId,
        semester: { in: staleFriendShares },
      },
    });
  }
  const sharedPlans = Object.fromEntries(
    Object.entries(allFriendPlans).filter(([semester]) =>
      isSemester(semester) && sharedSemesters.has(semester)
    )
  );

  return {
    profile: toProfile(friend),
    ownPlans: toPlans(ownSemesters),
    sharedPlans,
    sharingPermissions,
  };
}

export async function updateFriendPlanShare(
  ownerId: string,
  friendId: string,
  semester: string,
  share: boolean
): Promise<string[] | null> {
  if (!isSemester(semester)) throw new Error("Choose a valid semester.");
  const friendship = await getAcceptedFriendship(ownerId, friendId);
  if (!friendship) return null;

  const prisma = getPrismaClient();
  if (share) {
    const semesters = await getCoursePlan(ownerId);
    if (!semesters.some(({ term, year }) => `${term} ${year}` === semester)) {
      throw new Error("This semester plan is no longer available.");
    }
    await prisma.friendPlanShare.upsert({
      where: {
        friendshipId_ownerId_semester: {
          friendshipId: friendship.id,
          ownerId,
          semester,
        },
      },
      create: { friendshipId: friendship.id, ownerId, semester },
      update: {},
    });
  } else {
    await prisma.friendPlanShare.deleteMany({
      where: { friendshipId: friendship.id, ownerId, semester },
    });
  }

  const permissions = await prisma.friendPlanShare.findMany({
    where: { friendshipId: friendship.id, ownerId },
    select: { semester: true },
  });
  return permissions.map(({ semester: value }) => value).filter(isSemester);
}
