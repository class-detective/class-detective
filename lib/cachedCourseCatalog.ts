import { type CatalogCourse, isTermCode, isSubjectCode, readFixture, fetchFromSis } from "./courseCatalog";
import { normalizeCourseNumber } from "./courseInfo";
import { assertCourseDataOnline } from "./courseDataOffline";
import { getCachedCourseSections } from "./cachedCourseSections";

export async function getCourseCatalog(termCode: string, subjectCode: string, campusCode = "MAN"): Promise<{ courses: CatalogCourse[]; cachedAt: string | null }> {
  if (!isTermCode(termCode) || !isSubjectCode(subjectCode)) throw new Error("Choose a valid term and subject.");
  const fixture = process.env.COURSE_CATALOG_FIXTURE;
  if (fixture && termCode !== process.env.COURSE_DATA_OFFLINE_TERM) return { courses: await readFixture(fixture, termCode, subjectCode), cachedAt: null };
  let result;
  try {
    result = await getCachedCourseSections({ termCode, subjectCode, campusCode });
  } catch (error) {
    assertCourseDataOnline(termCode);
    try {
      return { courses: await fetchFromSis(termCode, subjectCode, campusCode), cachedAt: null };
    } catch {
      throw error;
    }
  }
  const catalog = new Map<string, CatalogCourse>();
  for (const section of result.data) {
    const subject = section.subject.toUpperCase();
    const courseNumber = normalizeCourseNumber(section.courseNumber);
    const key = `${subject} ${courseNumber}`;
    const existing = catalog.get(key);
    if (!existing) catalog.set(key, { subject, courseNumber, title: section.title, description: section.description });
    else {
      existing.title ||= section.title;
      existing.description ||= section.description;
    }
  }
  return { courses: [...catalog.values()], cachedAt: result.cachedAt };
}
