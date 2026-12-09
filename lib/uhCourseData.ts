export type ApiRecord = Record<string, unknown>;
export type CourseQuery = { termCode: string; subjectCode: string; campusCode: string };

export function getString(item: ApiRecord, ...fields: string[]): string {
  for (const field of fields) {
    const value = item[field];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

export const getCrn = (item: ApiRecord) => getString(item, "crn", "ssbsectCrn", "ssbsectCrn1");

export async function fetchUhRecords(endpoint: string, { termCode, subjectCode, campusCode }: CourseQuery): Promise<ApiRecord[]> {
  const url = new URL(`https://www.sis.hawaii.edu:9350/crseavail/api/${endpoint}`);
  url.searchParams.set("termCode", termCode);
  url.searchParams.set("subjectCode", subjectCode);
  url.searchParams.set("campusCode", campusCode);
  const response = await fetch(url.toString(), {
    headers: {
      Accept: "*/*",
      Referer: `https://www.sis.hawaii.edu:9350/crseavail/${termCode}/${campusCode}/${subjectCode}`,
      "X-Recaptcha-Token": "undefined",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`${endpoint} failed with status ${response.status}`);
  const data: unknown = await response.json();
  const records = Array.isArray(data) ? data : [data];
  if (!records.every((item) => item !== null && typeof item === "object" && !Array.isArray(item))) {
    throw new Error(`${endpoint} returned unexpected data`);
  }
  return records as ApiRecord[];
}

export async function fetchSectionCounts(query: CourseQuery): Promise<ApiRecord[] | null> {
  try {
    return await fetchUhRecords("section-counts", query);
  } catch (error) {
    console.warn("UH enrollment counts unavailable:", error);
    return null;
  }
}

export function selectSections(counts: ApiRecord[] | null, base: ApiRecord[], courses: ApiRecord[]): { sections: ApiRecord[]; fallback: boolean } {
  if (counts?.length) return { sections: counts, fallback: false };
  if (counts !== null && base.length === 0 && courses.length === 0) return { sections: [], fallback: false };

  const sections = new Map<string, ApiRecord>();
  for (const item of base) {
    const crn = getCrn(item);
    const subject = getString(item, "ssbsectSubjCode");
    const number = getString(item, "ssbsectCrseNumb");
    const sequence = getString(item, "ssbsectSeqNumb");
    if (crn && subject && number && sequence && !sections.has(crn)) {
      sections.set(crn, { ssbsectCrn: crn, ssbsectSubjCode: subject, ssbsectCrseNumb: number, ssbsectSeqNumb: sequence });
    }
  }
  if (!sections.size) throw new Error("No usable section records for enrollment fallback");
  return { sections: [...sections.values()], fallback: true };
}

export function numberOrNull(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function catalogCredits(course: ApiRecord): number | string | null {
  const low = numberOrNull(course.creditHrLow);
  const high = numberOrNull(course.creditHrHigh);
  if (low === null || low < 0 || (high !== null && high < low)) return null;
  return high !== null && high > low ? `${low}-${high}` : low;
}
