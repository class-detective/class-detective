import { getPrismaClient } from "@/lib/prisma";
import {
  FriendServiceError,
  isValidFriendCode,
  normalizeFriendCode,
  type FriendAccountSnapshot,
  type FriendAction,
  type FriendLookup,
  type FriendSnapshot,
  type Student,
} from "@/app/friends/friendData";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

function pairKey(firstId: string, secondId: string): string {
  return [firstId, secondId].sort().join(":");
}

function toStudent(user: { id: string; fullName: string | null; major: string | null }): Student {
  return {
    id: user.id,
    name: user.fullName ?? "Student",
    major: user.major ?? "Major not specified",
  };
}

async function relationshipForUsers(viewerId: string, targetId: string) {
  const friendship = await getPrismaClient().friendship.findUnique({
    where: { pairKey: pairKey(viewerId, targetId) },
    select: { requesterId: true, recipientId: true, status: true },
  });

  if (!friendship) return "none" as const;
  if (friendship.status === "ACCEPTED") return "friend" as const;
  return friendship.requesterId === viewerId ? "outgoing" as const : "incoming" as const;
}

export async function getFriendSnapshot(userId: string): Promise<FriendAccountSnapshot> {
  const [user, relationships] = await Promise.all([
    getPrismaClient().user.findUnique({
      where: { id: userId },
      select: { friendCode: true },
    }),
    getPrismaClient().friendship.findMany({
      where: { OR: [{ requesterId: userId }, { recipientId: userId }] },
      orderBy: { createdAt: "asc" },
      select: {
        requesterId: true,
        recipientId: true,
        status: true,
        requester: { select: { id: true, fullName: true, major: true } },
        recipient: { select: { id: true, fullName: true, major: true } },
      },
    }),
  ]);

  if (!user) {
    throw new FriendServiceError("not_found", "This student could not be found.");
  }

  const friends: Student[] = [];
  const incoming: Student[] = [];
  const outgoing: Student[] = [];

  for (const relationship of relationships) {
    const isRequester = relationship.requesterId === userId;
    const otherStudent = toStudent(isRequester ? relationship.recipient : relationship.requester);

    if (relationship.status === "ACCEPTED") {
      friends.push(otherStudent);
    } else if (isRequester) {
      outgoing.push(otherStudent);
    } else {
      incoming.push(otherStudent);
    }
  }

  return { friendCode: user.friendCode, friends, incoming, outgoing };
}

export async function findFriendByCode(userId: string, value: string): Promise<FriendLookup> {
  if (!isValidFriendCode(value)) {
    throw new FriendServiceError("invalid_code", "Enter a valid six-digit friend code.");
  }

  const user = await getPrismaClient().user.findUnique({
    where: { friendCode: normalizeFriendCode(value) },
    select: { id: true, fullName: true, major: true },
  });

  if (!user) {
    throw new FriendServiceError(
      "not_found",
      "No student found with that friend code. Check the code and try again."
    );
  }
  if (user.id === userId) {
    throw new FriendServiceError("self", "You cannot add yourself as a friend.");
  }

  return {
    student: toStudent(user),
    relationship: await relationshipForUsers(userId, user.id),
  };
}

export async function changeFriendship(
  userId: string,
  targetId: string,
  action: FriendAction
): Promise<FriendSnapshot> {
  if (!UUID_PATTERN.test(targetId)) {
    throw new FriendServiceError("not_found", "This student could not be found.");
  }
  const prisma = getPrismaClient();
  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true },
  });
  if (!target) {
    throw new FriendServiceError("not_found", "This student could not be found.");
  }
  if (target.id === userId) {
    throw new FriendServiceError("self", "You cannot add yourself as a friend.");
  }

  const canonicalTargetId = target.id;
  const key = pairKey(userId, canonicalTargetId);

  if (action === "send") {
    try {
      await prisma.friendship.create({
        data: { pairKey: key, requesterId: userId, recipientId: canonicalTargetId },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new FriendServiceError("conflict", "A request or friendship already exists.");
      }
      throw error;
    }
  } else if (action === "accept") {
    const result = await prisma.friendship.updateMany({
      where: {
        pairKey: key,
        requesterId: canonicalTargetId,
        recipientId: userId,
        status: "PENDING",
      },
      data: { status: "ACCEPTED" },
    });
    if (result.count !== 1) {
      throw new FriendServiceError("conflict", "This action is no longer available. Refresh your friends and try again.");
    }
  } else if (action === "decline" || action === "cancel") {
    const result = await prisma.friendship.deleteMany({
      where: {
        pairKey: key,
        requesterId: action === "decline" ? canonicalTargetId : userId,
        recipientId: action === "decline" ? userId : canonicalTargetId,
        status: "PENDING",
      },
    });
    if (result.count !== 1) {
      throw new FriendServiceError("conflict", "This action is no longer available. Refresh your friends and try again.");
    }
  } else {
    const result = await prisma.friendship.deleteMany({
      where: { pairKey: key, status: "ACCEPTED" },
    });
    if (result.count !== 1) {
      throw new FriendServiceError("conflict", "This action is no longer available. Refresh your friends and try again.");
    }
  }

  return getFriendSnapshot(userId);
}
