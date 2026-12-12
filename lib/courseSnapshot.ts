export const COURSE_CACHE_WRITE_COOLDOWN_MS = 15 * 60 * 1000;

export type Snapshot<T> = { data: T; fetchedAt: Date; complete: boolean };
export type SnapshotStore<T> = {
  read(key: string): Promise<Snapshot<T> | null>;
  write(key: string, snapshot: Snapshot<T>): Promise<boolean>;
};
export type SnapshotResult<T> = {
  data: T;
  cachedAt: string | null;
  complete: boolean;
  persisted: boolean;
  retained?: boolean;
};

export async function loadWithFallback<T>(
  key: string,
  load: () => Promise<{ data: T; complete: boolean; cacheable?: boolean }>,
  store: SnapshotStore<T>,
  { preferCompleteCache = false }: { preferCompleteCache?: boolean } = {},
): Promise<SnapshotResult<T>> {
  const fetchedAt = new Date();
  async function readCache(): Promise<Snapshot<T> | null> {
    try {
      const cached = await store.read(key);
      return cached && !isEmpty(cached.data) ? cached : null;
    } catch (error) {
      console.warn("Course cache read failed:", error);
      return null;
    }
  }
  function cachedResult(cached: Snapshot<T>): SnapshotResult<T> {
    return { data: cached.data, cachedAt: cached.fetchedAt.toISOString(), complete: cached.complete, persisted: true };
  }
  let live: { data: T; complete: boolean; cacheable?: boolean };
  try {
    live = await load();
  } catch (error) {
    const cached = await readCache();
    if (!cached) throw error;
    return cachedResult(cached);
  }
  const empty = isEmpty(live.data);
  if (empty || live.cacheable === false) {
    const cached = await readCache();
    if (cached && (empty || cached.complete)) return cachedResult(cached);
    return { data: live.data, complete: live.complete && live.cacheable !== false, cachedAt: null, persisted: false, ...(cached ? { retained: true } : {}) };
  }
  let persisted = false;
  let retained = false;
  try {
    persisted = await store.write(key, { data: live.data, complete: live.complete, fetchedAt });
    if (!persisted) {
      const cached = await readCache();
      if (preferCompleteCache && !live.complete && cached?.complete) return cachedResult(cached);
      retained = Boolean(cached);
    }
  } catch (error) {
    console.warn("Course cache write failed:", error);
    if (preferCompleteCache && !live.complete) {
      const cached = await readCache();
      if (cached?.complete) return cachedResult(cached);
    }
  }
  return { data: live.data, complete: live.complete, cachedAt: null, persisted, ...(retained ? { retained: true } : {}) };
}

function isEmpty(data: unknown): boolean {
  return Array.isArray(data) && data.length === 0;
}

export function snapshotHeaders(result: Pick<SnapshotResult<unknown>, "cachedAt" | "complete" | "persisted" | "retained">): Record<string, string> {
  return {
    "Cache-Control": "no-store",
    "X-Course-Data-Source": result.cachedAt ? "cached" : "live",
    "X-Course-Data-Completeness": result.complete ? "complete" : "partial",
    "X-Course-Cache-Status": result.cachedAt || result.retained ? "retained" : result.persisted ? "saved" : "unavailable",
    ...(result.cachedAt ? { "X-Course-Cached-At": result.cachedAt } : {}),
  };
}

export function cachedAtFromHeaders(headers: Headers): string | null {
  const value = headers.get("X-Course-Cached-At");
  return headers.get("X-Course-Data-Source") === "cached" && value && Number.isFinite(Date.parse(value)) ? value : null;
}

export function withoutEnrollment<T extends { seatsAvailable: unknown; enrollment: unknown; maximumEnrollment: unknown; waitlistAvailable: unknown; waitlistCount: unknown }>(sections: T[]): T[] {
  return sections.map((section) => ({ ...section, seatsAvailable: null, enrollment: null, maximumEnrollment: null, waitlistAvailable: null, waitlistCount: null }));
}
