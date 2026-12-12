import { getString } from "./uhCourseData";

const apiBase = "https://www.sis.hawaii.edu:9350/crseavail/api";
const headers = {
  Accept: "*/*",
  Referer: "https://www.sis.hawaii.edu:9350/crseavail/",
  "X-Recaptcha-Token": "undefined",
};

export function validSubjectCode(value: string): boolean {
  return /^[A-Z][A-Z0-9]{0,9}$/.test(value);
}

export function subjectsFromIndex(payload: unknown, termCode: string, campusCode: string): string[] {
  if (!Array.isArray(payload)) throw new Error("Unexpected subject index format");
  const subjects = new Set<string>();
  for (const row of payload) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Unexpected subject index record");
    const term = getString(row, "stvtermCode");
    const campus = getString(row, "ssbsectCampCode");
    const subject = getString(row, "stvsubjCode").toUpperCase();
    if (!/^\d{6}$/.test(term) || !campus || !validSubjectCode(subject)) throw new Error("Unexpected subject index record");
    if (term === termCode && campus === campusCode) subjects.add(subject);
  }
  return [...subjects].sort();
}

export async function discoverSubjects(termCode: string, campusCode: string, fetcher: typeof fetch = fetch): Promise<{ data: string[]; complete: boolean }> {
  try {
    const response = await fetcher(`${apiBase}/subjects`, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`UH subjects request failed: ${response.status}`);
    const data = subjectsFromIndex(await response.json(), termCode, campusCode);
    if (data.length) return { data, complete: true };
  } catch (error) {
    console.warn("UH subject index unavailable:", error);
  }
  const params = new URLSearchParams({ termCode });
  const response = await fetcher(`${apiBase}/crosslist?${params}`, {
    headers: { ...headers, Referer: `https://www.sis.hawaii.edu:9350/crseavail/${termCode}/${campusCode}` },
    cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`UH API request failed: ${response.status}`);
  const records: unknown = await response.json();
  if (!Array.isArray(records) || !records.every(record => record && typeof record === "object" && !Array.isArray(record))) throw new Error("Unexpected subject list format");
  const data = [...new Set(records.filter(record => getString(record, "ssbsectCampCode") === campusCode).map(record => getString(record, "ssbsectSubjCode").toUpperCase()).filter(validSubjectCode))].sort();
  if (!data.length) throw new Error("UH returned no recognizable subjects for this campus");
  return { data, complete: false };
}
