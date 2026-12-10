import type { FriendPlanService, FriendPlanSnapshot, Plans } from "./friendPlanService";
import { createMockFriendPlanService } from "./mockFriendPlanService";
import { days, type Course, type Plan, type Semester } from "./comparison";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSemesterList(value: unknown): value is Semester[] {
  return Array.isArray(value) && value.every((semester) =>
    typeof semester === "string" && /^(Spring|Summer|Fall) \d{4}$/.test(semester)
  );
}

function isCourse(value: unknown): value is Course {
  return isRecord(value) &&
    typeof value.code === "string" &&
    typeof value.name === "string" &&
    (typeof value.sectionId === "string" || value.sectionId === null) &&
    (value.referenceTermCode === undefined || (typeof value.referenceTermCode === "string" && /^\d{4}(10|30|40)$/.test(value.referenceTermCode))) &&
    Array.isArray(value.meetings) &&
    value.meetings.every((meeting) =>
      isRecord(meeting) &&
      days.some((day) => day === meeting.day) &&
      typeof meeting.start === "number" &&
      typeof meeting.end === "number"
    );
}

function isPlan(value: unknown): value is Plan {
  return isRecord(value) &&
    typeof value.published === "boolean" &&
    Array.isArray(value.courses) &&
    value.courses.every(isCourse);
}

function isPlans(value: unknown): value is Plans {
  return isRecord(value) && Object.values(value).every(isPlan);
}

function isSnapshot(value: unknown): value is FriendPlanSnapshot {
  return isRecord(value) &&
    isRecord(value.profile) &&
    typeof value.profile.id === "string" &&
    typeof value.profile.name === "string" &&
    typeof value.profile.major === "string" &&
    isPlans(value.ownPlans) &&
    isPlans(value.sharedPlans) &&
    isSemesterList(value.sharingPermissions);
}

export function createFriendPlanService(initialSnapshot: FriendPlanSnapshot, fetcher: typeof fetch = fetch): FriendPlanService {
  const { id: friendId } = initialSnapshot.profile;
  if (process.env.NODE_ENV === "development" && !/^[0-9a-f-]{36}$/i.test(friendId)) {
    return createMockFriendPlanService(initialSnapshot);
  }

  async function request(method: "GET" | "POST", body?: { semester: Semester; share: boolean }) {
    const response = await fetcher(`/api/friends/${encodeURIComponent(friendId)}/plans`, {
      method,
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    let result: unknown;
    try {
      result = await response.json();
    } catch {
      throw new Error("Unable to update plan sharing. Please try again.");
    }
    if (!response.ok) {
      throw new Error(isRecord(result) && typeof result.error === "string"
        ? result.error
        : "Unable to update plan sharing. Please try again.");
    }
    return result;
  }

  async function getSnapshot(targetId: string) {
    if (targetId !== friendId) throw new Error("Friend not found.");
    const result = await request("GET");
    if (!isSnapshot(result)) throw new Error("Friend plans returned an invalid response.");
    return result;
  }

  async function update(targetId: string, semester: Semester, share: boolean) {
    if (targetId !== friendId) throw new Error("Friend not found.");
    const result = await request("POST", { semester, share });
    if (!isRecord(result) || !isSemesterList(result.sharingPermissions)) {
      throw new Error("Plan sharing returned an invalid response.");
    }
    return result.sharingPermissions;
  }

  return {
    getSnapshot,
    sharePlan: (targetId, semester) => update(targetId, semester, true),
    stopSharingPlan: (targetId, semester) => update(targetId, semester, false),
  };
}
