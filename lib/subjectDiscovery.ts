import { getString } from "./uhCourseData";

export function validSubjectCode(value: string): boolean {
  return /^[A-Z][A-Z0-9]{0,9}$/.test(value);
}

export function subjectsFromSchedule(html: string, termCode: string, campusCode: string): string[] {
  const subjects = new Set<string>();
  const base = "https://www.sis.hawaii.edu/uhdad/avail.classes";
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    try {
      const url = new URL((match[1] ?? match[2] ?? match[3]).replace(/&amp;|&#38;/gi, "&"), base);
      if (url.origin !== new URL(base).origin || url.pathname !== "/uhdad/avail.classes") continue;
      if (url.searchParams.get("i") !== campusCode || url.searchParams.get("t") !== termCode) continue;
      const subject = url.searchParams.get("s")?.trim().toUpperCase() ?? "";
      if (validSubjectCode(subject)) subjects.add(subject);
    } catch { continue; }
  }
  return [...subjects].sort();
}

export async function discoverSubjects(termCode: string, campusCode: string, fetcher: typeof fetch = fetch): Promise<{ data: string[]; complete: boolean }> {
  const schedule = new URL("https://www.sis.hawaii.edu/uhdad/avail.classes");
  schedule.searchParams.set("i", campusCode);
  schedule.searchParams.set("t", termCode);
  try {
    const response = await fetcher(schedule, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`UH schedule request failed: ${response.status}`);
    const data = subjectsFromSchedule(await response.text(), termCode, campusCode);
    if (data.length) return { data, complete: true };
  } catch (error) {
    console.warn("UH schedule departments unavailable:", error);
  }
  const params = new URLSearchParams({ termCode });
  const response = await fetcher(`https://www.sis.hawaii.edu:9350/crseavail/api/crosslist?${params}`, {
    headers: { Accept: "*/*", Referer: `https://www.sis.hawaii.edu:9350/crseavail/${termCode}/${campusCode}`, "X-Recaptcha-Token": "undefined" },
    cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`UH API request failed: ${response.status}`);
  const records: unknown = await response.json();
  if (!Array.isArray(records) || !records.every(record => record && typeof record === "object" && !Array.isArray(record))) throw new Error("Unexpected subject list format");
  const data = [...new Set(records.filter(record => getString(record, "ssbsectCampCode") === campusCode).map(record => getString(record, "ssbsectSubjCode").toUpperCase()).filter(validSubjectCode))].sort();
  if (!data.length) throw new Error("UH returned no recognizable subjects for this campus");
  return { data, complete: false };
}
