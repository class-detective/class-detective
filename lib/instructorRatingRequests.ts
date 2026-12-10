export type ProfessorRating = {
  name: string;
  rating: number | null;
  numRatings: number | null;
  profileUrl: string;
};

// Share identical in-flight lookups across repeated sections and CSS-hidden
// responsive layouts. Do not cache failures or retain results indefinitely.
const pending = new Map<string, Promise<ProfessorRating[]>>();

export function fetchInstructorRatings(campusCode: string, names: string[]): Promise<ProfessorRating[]> {
  const instructors = [...new Set(names.map((name) => name.trim()).filter(Boolean))].sort();
  if (!instructors.length) return Promise.resolve([]);
  const key = JSON.stringify([campusCode, instructors]);
  const existing = pending.get(key);
  if (existing) return existing;

  const request = (async () => {
    // The existing route accepts at most 20 instructors per request.
    const results: ProfessorRating[] = [];
    for (let i = 0; i < instructors.length; i += 20) {
      const response = await fetch("/api/rmp/ratings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campusCode, instructors: instructors.slice(i, i + 20) }),
      });
      if (!response.ok) throw new Error("Rating lookup failed.");
      const result = await response.json() as { ratings?: ProfessorRating[] };
      if (!Array.isArray(result.ratings)) throw new Error("Unexpected rating response.");
      results.push(...result.ratings);
    }
    return results;
  })().finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
