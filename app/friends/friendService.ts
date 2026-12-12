import {
  FriendServiceError,
  type FriendAccountSnapshot,
  type FriendAction,
  type FriendLookup,
  type FriendRequests,
  type FriendSnapshot,
  type Student,
} from "./friendData";

export interface FriendService {
  getSnapshot(): Promise<FriendAccountSnapshot>;
  getFriendCode(): Promise<string | null>;
  getFriends(): Promise<Student[]>;
  getFriendRequests(): Promise<FriendRequests>;
  findFriendByCode(code: string): Promise<FriendLookup>;
  sendFriendRequest(userId: string): Promise<FriendSnapshot>;
  acceptFriendRequest(userId: string): Promise<FriendSnapshot>;
  declineFriendRequest(userId: string): Promise<FriendSnapshot>;
  cancelFriendRequest(userId: string): Promise<FriendSnapshot>;
  removeFriend(userId: string): Promise<FriendSnapshot>;
}

type Fetcher = typeof fetch;
type Guard<T> = (value: unknown) => value is T;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStudent(value: unknown): value is Student {
  return isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.major === "string";
}

function isStudentList(value: unknown): value is Student[] {
  return Array.isArray(value) && value.every(isStudent);
}

function isSnapshot(value: unknown): value is FriendSnapshot {
  return isRecord(value) &&
    isStudentList(value.friends) &&
    isStudentList(value.incoming) &&
    isStudentList(value.outgoing);
}

function isAccountSnapshot(value: unknown): value is FriendAccountSnapshot {
  return isRecord(value) &&
    typeof value.friendCode === "string" &&
    isStudentList(value.friends) &&
    isStudentList(value.incoming) &&
    isStudentList(value.outgoing);
}

function isLookup(value: unknown): value is FriendLookup {
  return isRecord(value) &&
    isStudent(value.student) &&
    (value.relationship === "none" ||
      value.relationship === "friend" ||
      value.relationship === "incoming" ||
      value.relationship === "outgoing");
}

function isFriendErrorCode(value: unknown): value is FriendServiceError["code"] {
  return value === "invalid_code" ||
    value === "self" ||
    value === "not_found" ||
    value === "conflict" ||
    value === "unavailable";
}

export function createFriendService(fetcher: Fetcher = fetch): FriendService {
  async function request<T>(init: RequestInit, guard: Guard<T>): Promise<T> {
    const response = await fetcher("/api/friends", {
      ...init,
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...init.headers },
    });

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new FriendServiceError("unavailable", "Friends are temporarily unavailable. Please try again.");
    }

    if (!response.ok) {
      const message = isRecord(body) && typeof body.error === "string"
        ? body.error
        : "Friends are temporarily unavailable. Please try again.";
      const code = isRecord(body) && isFriendErrorCode(body.code)
        ? body.code
        : "unavailable";
      throw new FriendServiceError(code, message);
    }

    if (!guard(body)) {
      throw new FriendServiceError("unavailable", "Friends are temporarily unavailable. Please try again.");
    }
    return body;
  }

  async function update(action: FriendAction, userId: string): Promise<FriendSnapshot> {
    const snapshot = await request(
      { method: "POST", body: JSON.stringify({ action, userId }) },
      isSnapshot
    );
    if (typeof window !== "undefined") window.dispatchEvent(new Event("class-detective:friends-changed"));
    return snapshot;
  }

  const getSnapshot = () => request({ method: "GET" }, isAccountSnapshot);

  return {
    getSnapshot,
    async getFriendCode() {
      return (await getSnapshot()).friendCode;
    },
    async getFriends() {
      return (await getSnapshot()).friends;
    },
    async getFriendRequests() {
      const { incoming, outgoing } = await getSnapshot();
      return { incoming, outgoing };
    },
    findFriendByCode: (code) =>
      request({ method: "POST", body: JSON.stringify({ action: "find", code }) }, isLookup),
    sendFriendRequest: (userId) => update("send", userId),
    acceptFriendRequest: (userId) => update("accept", userId),
    declineFriendRequest: (userId) => update("decline", userId),
    cancelFriendRequest: (userId) => update("cancel", userId),
    removeFriend: (userId) => update("remove", userId),
  };
}
