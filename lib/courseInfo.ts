// Helpers for the course info page (/courses/ICS-314).

export function normalizeCourseNumber(value: string): string {
  const normalized = value.trim().toUpperCase();
  return /^(\d{3}[A-Z])\d$/.test(normalized) || /^\d{4}$/.test(normalized)
    ? normalized.slice(0, -1)
    : normalized;
}

/** "ICS-314" -> { subject: "ICS", courseNumber: "314" } */
export function parseCourseKey(
  courseKey: string
): { subject: string; courseNumber: string } | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(courseKey);
  } catch {
    return null;
  }
  const match = decoded
    .trim()
    .toUpperCase()
    .match(/^([A-Z]{2,5})[-\s]?(\d{3}[A-Z]?\d?)$/);

  return match ? { subject: match[1], courseNumber: normalizeCourseNumber(match[2]) } : null;
}

export type CourseNavigationContext = {
  termCode: string;
  campusCode: string;
  plannedTermCode?: string;
};

export const defaultCourseTerm = "202730";
const courseBrowseTerms = ["202730", "202733", "202710", "202713", "202640", "202643", "202630", "202633"];

export function courseTermLabel(code: string): string {
  const match = /^(\d{4})(10|13|30|33|40|43)$/.exec(code);
  if (!match) return code;
  const year = Number(match[1]);
  const suffix = match[2];
  const season = suffix.startsWith("1") ? "Fall" : suffix.startsWith("3") ? "Spring" : "Summer";
  return `${season}${suffix.endsWith("3") ? " Extension" : ""} ${season === "Fall" ? year - 1 : year}`;
}

export function courseTermFromSemester(semester: string): string | undefined {
  const match = /^(Spring|Summer|Fall) (\d{4})$/.exec(semester);
  if (!match) return undefined;
  const [, term, year] = match;
  return term === "Fall" ? `${Number(year) + 1}10` : `${year}${term === "Spring" ? "30" : "40"}`;
}

export function courseTermOptions(selectedTerm: string): string[] {
  return [...new Set([...courseBrowseTerms, selectedTerm])]
    .filter((code) => /^\d{4}(10|13|30|33|40|43)$/.test(code))
    .sort((a, b) => Number(b.slice(0, 4)) - Number(a.slice(0, 4)) || Number(b.slice(4, 5)) - Number(a.slice(4, 5)) || a.localeCompare(b));
}

function withCourseContext(path: string, context?: CourseNavigationContext): string {
  if (!context) return path;
  const query = new URLSearchParams({ termCode: context.termCode, campusCode: context.campusCode, semester: courseTermLabel(context.termCode) });
  if (context.plannedTermCode && context.plannedTermCode !== context.termCode) query.set("plannedTermCode", context.plannedTermCode);
  return `${path}?${query.toString()}`;
}

export function courseHref(subject: string, courseNumber: string, context?: CourseNavigationContext): string {
  return withCourseContext(`/courses/${encodeURIComponent(`${subject.trim().toUpperCase()}-${normalizeCourseNumber(courseNumber)}`)}`, context);
}

export function courseCodeHref(code: string, context?: CourseNavigationContext): string {
  const key = parseCourseKey(code);
  return key ? courseHref(key.subject, key.courseNumber, context) : withCourseContext(`/courses/${encodeURIComponent(code.trim().replace(/\s+/g, "-"))}`, context);
}

export function plannedCourseHref(code: string, targetTerm: string, referenceTerm?: string): string {
  return courseCodeHref(code, { termCode: referenceTerm ?? targetTerm, campusCode: "MAN", plannedTermCode: referenceTerm ? targetTerm : undefined });
}

/**
 * UH course descriptions put the prerequisites inline, e.g.
 * "Team-oriented development... Pre: 211 and 241, or consent."
 * Splits that into the description and the prerequisite text.
 */
export function splitDescription(description: string): {
  summary: string;
  prerequisites: string | null;
} {
  const text = description.replace(/\s+/g, " ").trim();
  const corequisitePattern = /\bco[- ]?requisites?\s*:\s*[\s\S]*?(?:\.(?=\s|$)|$)/gi;
  const withoutCorequisites = text.replace(corequisitePattern, " ").replace(/\s+/g, " ").trim();
  const match = withoutCorequisites.match(/\b(?:Pre|Prerequisites?):\s*/i);

  if (!match || match.index === undefined) {
    return { summary: withoutCorequisites, prerequisites: null };
  }

  const before = withoutCorequisites.slice(0, match.index).trim();
  const afterLabel = withoutCorequisites.slice(match.index + match[0].length);
  const end = afterLabel.search(/\.(\s|$)/);
  const prerequisites = (end === -1 ? afterLabel : afterLabel.slice(0, end)).trim();
  const rest = end === -1 ? "" : afterLabel.slice(end + 1).trim();

  return {
    summary: [before, rest].filter(Boolean).join(" "),
    prerequisites: prerequisites || null,
  };
}
