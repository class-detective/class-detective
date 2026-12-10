import { getCourseCatalog } from "./cachedCourseCatalog";
import { getAcceptedFriendship } from "./friendPlans";
import { getPrismaClient } from "./prisma";
import { findSharedEligibleCourses, type SharedEligibleCourse } from "./sharedEligibility";
import { getSavedTranscript } from "./transcripts";

/** Whether the viewer shares eligibility with this friend, and whether the friend shares back. */
export type EligibilitySharing = { sharing: boolean; friendSharing: boolean };

export type SharedEligibility =
  | ({ status: "not_sharing" } & EligibilitySharing)
  | ({ status: "missing_transcript"; missing: "you" | "friend" | "both" } & EligibilitySharing)
  | ({ status: "ready"; courses: SharedEligibleCourse[]; cachedAt?: string } & EligibilitySharing);

async function sharingFor(friendshipId: string, viewerId: string, friendId: string): Promise<EligibilitySharing> {
  const shares = await getPrismaClient().friendEligibilityShare.findMany({
    where: { friendshipId, ownerId: { in: [viewerId, friendId] } },
    select: { ownerId: true },
  });
  return {
    sharing: shares.some(({ ownerId }) => ownerId === viewerId),
    friendSharing: shares.some(({ ownerId }) => ownerId === friendId),
  };
}

/** Null when the two students aren't accepted friends. */
export async function getEligibilitySharing(viewerId: string, friendId: string): Promise<EligibilitySharing | null> {
  const friendship = await getAcceptedFriendship(viewerId, friendId);
  return friendship ? sharingFor(friendship.id, viewerId, friendId) : null;
}

/** Turns the viewer's eligibility sharing with one friend on or off. Null when they aren't accepted friends. */
export async function setEligibilitySharing(viewerId: string, friendId: string, share: boolean): Promise<EligibilitySharing | null> {
  const friendship = await getAcceptedFriendship(viewerId, friendId);
  if (!friendship) return null;
  const prisma = getPrismaClient();
  if (share) {
    await prisma.friendEligibilityShare.upsert({
      where: { friendshipId_ownerId: { friendshipId: friendship.id, ownerId: viewerId } },
      create: { friendshipId: friendship.id, ownerId: viewerId },
      update: {},
    });
  } else {
    await prisma.friendEligibilityShare.deleteMany({ where: { friendshipId: friendship.id, ownerId: viewerId } });
  }
  return sharingFor(friendship.id, viewerId, friendId);
}

/**
 * Courses in a term and subject that both friends are eligible for, computed
 * from both saved transcripts on the server. Only works when both students
 * share their eligibility with each other. Null when they aren't accepted friends.
 */
export async function getSharedEligibility(viewerId: string, friendId: string, termCode: string, subjectCode: string): Promise<SharedEligibility | null> {
  const friendship = await getAcceptedFriendship(viewerId, friendId);
  if (!friendship) return null;
  const sharing = await sharingFor(friendship.id, viewerId, friendId);
  if (!sharing.sharing || !sharing.friendSharing) return { status: "not_sharing", ...sharing };

  const [mine, theirs] = await Promise.all([getSavedTranscript(viewerId), getSavedTranscript(friendId)]);
  if (!mine || !theirs) {
    return { status: "missing_transcript", missing: !mine && !theirs ? "both" : !mine ? "you" : "friend", ...sharing };
  }

  const catalog = await getCourseCatalog(termCode, subjectCode);
  return { status: "ready", courses: findSharedEligibleCourses(catalog.courses, mine.transcript.courses, theirs.transcript.courses), ...(catalog.cachedAt ? { cachedAt: catalog.cachedAt } : {}), ...sharing };
}
