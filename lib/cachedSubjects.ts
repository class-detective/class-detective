import { assertCourseDataOnline } from "./courseDataOffline";
import { loadWithFallback } from "./courseSnapshot";
import { courseSnapshotStore } from "./courseSnapshotStore";
import { subjectSnapshotKey } from "./courseQuery";

const store = courseSnapshotStore((value): value is string[] => Array.isArray(value) && value.every((subject) => typeof subject === "string"));

export async function getCachedSubjects(termCode: string, campusCode: string) {
  return loadWithFallback(subjectSnapshotKey(termCode, campusCode), async () => {
    assertCourseDataOnline(termCode);
    const params = new URLSearchParams({ termCode });
    const response = await fetch(`https://www.sis.hawaii.edu:9350/crseavail/api/crosslist?${params}`, {
      headers: {
        Accept: "*/*",
        Referer: `https://www.sis.hawaii.edu:9350/crseavail/${termCode}/${campusCode}`,
        "X-Recaptcha-Token": "undefined",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`UH API request failed: ${response.status}`);
    const data: unknown = await response.json();
    if (!Array.isArray(data) || !data.every((course) => course && typeof course === "object" && !Array.isArray(course))) {
      throw new Error("Unexpected subject list format");
    }
    const subjects = [...new Set(data.filter((course) => course.ssbsectCampCode === campusCode).map((course) => course.ssbsectSubjCode).filter((subject): subject is string => typeof subject === "string" && Boolean(subject)))].sort();
    if (data.length > 0 && !data.some((course) => typeof course.ssbsectCampCode === "string" && typeof course.ssbsectSubjCode === "string")) {
      throw new Error("UH returned no recognizable subject records");
    }
    return { data: subjects, complete: true };
  }, store);
}
