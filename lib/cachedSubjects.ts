import { assertCourseDataOnline } from "./courseDataOffline";
import { loadWithFallback, type SnapshotResult } from "./courseSnapshot";
import { courseSnapshotStore } from "./courseSnapshotStore";
import { subjectSnapshotKey } from "./courseQuery";
import { discoverSubjects } from "./subjectDiscovery";

const store = courseSnapshotStore((value): value is string[] => Array.isArray(value) && value.every((subject) => typeof subject === "string"));
const pending = new Map<string, Promise<SnapshotResult<string[]>>>();

export async function getCachedSubjects(termCode: string, campusCode: string) {
  const key = subjectSnapshotKey(termCode, campusCode);
  const existing = pending.get(key);
  if (existing) return existing;
  const request = loadWithFallback(key, async () => {
    assertCourseDataOnline(termCode);
    return discoverSubjects(termCode, campusCode);
  }, store, { preferCompleteCache: true }).catch(async (error) => {
    const legacy = await store.read(`subjects:v1:${termCode}:${campusCode}`).catch(() => null);
    if (!legacy) throw error;
    return { data: legacy.data, cachedAt: legacy.fetchedAt.toISOString(), complete: false, persisted: true };
  });
  pending.set(key, request);
  try { return await request; } finally { pending.delete(key); }
}
