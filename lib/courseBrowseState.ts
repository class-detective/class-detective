// Course Browse view state: semester, campus, department, search and filters.
// It is kept in the URL and in this tab's sessionStorage so leaving for a
// course page and coming back (Back to search, the browser's back button, the
// navbar, or a reload) shows the same results instead of the defaults.

export interface SemesterOption {
  label: string;
  code: string;
}

export const COURSE_BROWSE_SEMESTERS: SemesterOption[] = [
  { label: "Spring 2027", code: "202730" },
  { label: "Spring Extension 2027", code: "202733" },
  { label: "Fall 2026", code: "202710" },
  { label: "Fall Extension 2026", code: "202713" },
  { label: "Summer 2026", code: "202640" },
  { label: "Summer Extension 2026", code: "202643" },
  { label: "Spring 2026", code: "202630" },
  { label: "Spring Extension 2026", code: "202633" },
];

export const COURSE_BROWSE_CAMPUSES = [
  { code: "HAW", name: "Hawaiʻi Community College" },
  { code: "HON", name: "Honolulu Community College" },
  { code: "KAP", name: "Kapiʻolani Community College" },
  { code: "KAU", name: "Kauaʻi Community College" },
  { code: "LEE", name: "Leeward Community College" },
  { code: "HIL", name: "UH Hilo" },
  { code: "MAN", name: "UH Mānoa" },
  { code: "MAU", name: "UH Maui College" },
  { code: "WOA", name: "UH West Oʻahu" },
  { code: "WIN", name: "Windward Community College" },
] as const;

/** Human-readable label for a catalog campus; keep codes for API requests. */
export function courseCampusName(code: string): string {
  return COURSE_BROWSE_CAMPUSES.find((campus) => campus.code === code.trim().toUpperCase())?.name ?? "Unknown campus";
}

export const COURSE_BROWSE_DAYS = ["M", "T", "W", "R", "F", "S"] as const;

export interface CourseBrowseState {
  termCode: string;
  campusCode: string;
  subject: string;
  query: string;
  days: string[];
  startTime: string;
  endTime: string;
  instructor: string;
  level: string;
  credits: string;
  /** The course row that was expanded, such as "ICS-314". */
  openKey: string | null;
}

export const DEFAULT_COURSE_BROWSE_STATE: CourseBrowseState = {
  termCode: "202730",
  campusCode: "MAN",
  subject: "ICS",
  query: "",
  days: [],
  startTime: "",
  endTime: "",
  instructor: "",
  level: "",
  credits: "",
  openKey: null,
};

export const COURSE_BROWSE_STORAGE_KEY = "class-detective:course-browse";

const MAX_TEXT_LENGTH = 100;
const PARAM_NAMES = ["termCode", "campusCode", "subject", "q", "days", "start", "end", "instructor", "level", "credits", "open"] as const;

type ParamSource = { get(name: string): string | null };

function text(value: string | null): string {
  return (value ?? "").trim().slice(0, MAX_TEXT_LENGTH);
}

function matching(value: string | null, pattern: RegExp): string {
  const trimmed = (value ?? "").trim();
  return pattern.test(trimmed) ? trimmed : "";
}

/** True when the URL carries any Course Browse setting. */
export function hasCourseBrowseParams(params: ParamSource): boolean {
  return PARAM_NAMES.some((name) => params.get(name) !== null);
}

/**
 * Reads Course Browse state from URL-style parameters. Anything missing or
 * invalid falls back to the default, so a hand-edited or stale link never
 * breaks the page.
 */
export function parseCourseBrowseState(params: ParamSource): CourseBrowseState {
  const defaults = DEFAULT_COURSE_BROWSE_STATE;
  const termCode = params.get("termCode") ?? "";
  const campusCode = (params.get("campusCode") ?? "").toUpperCase();
  const subject = matching(params.get("subject")?.toUpperCase() ?? null, /^[A-Z]{2,8}$/);
  const dayParam = (params.get("days") ?? "").toUpperCase();
  const days = COURSE_BROWSE_DAYS.filter((day) => dayParam.includes(day));
  let startTime = matching(params.get("start"), /^([01]\d|2[0-3]):[0-5]\d$/);
  let endTime = matching(params.get("end"), /^([01]\d|2[0-3]):[0-5]\d$/);
  if (startTime && endTime && startTime > endTime) [startTime, endTime] = [endTime, startTime];
  const openKey = matching(params.get("open")?.toUpperCase() ?? null, /^[A-Z]{2,8}-\d{3,4}[A-Z]{0,2}$/);

  return {
    termCode: COURSE_BROWSE_SEMESTERS.some((semester) => semester.code === termCode) ? termCode : defaults.termCode,
    campusCode: COURSE_BROWSE_CAMPUSES.some((campus) => campus.code === campusCode) ? campusCode : defaults.campusCode,
    subject: subject || defaults.subject,
    query: text(params.get("q")),
    days,
    startTime,
    endTime,
    instructor: text(params.get("instructor")),
    level: matching(params.get("level"), /^[1-9]00$/),
    credits: matching(params.get("credits"), /^\d{1,2}(\.\d{1,2})?$/),
    openKey: openKey || null,
  };
}

/** URL query for a state, leaving out anything that matches the defaults. */
export function courseBrowseQuery(state: CourseBrowseState): string {
  const defaults = DEFAULT_COURSE_BROWSE_STATE;
  const params = new URLSearchParams();
  if (state.termCode !== defaults.termCode) params.set("termCode", state.termCode);
  if (state.campusCode !== defaults.campusCode) params.set("campusCode", state.campusCode);
  if (state.subject !== defaults.subject) params.set("subject", state.subject);
  if (state.query.trim()) params.set("q", state.query.trim().slice(0, MAX_TEXT_LENGTH));
  const days = COURSE_BROWSE_DAYS.filter((day) => state.days.includes(day)).join("");
  if (days) params.set("days", days);
  if (state.startTime) params.set("start", state.startTime);
  if (state.endTime) params.set("end", state.endTime);
  if (state.instructor) params.set("instructor", state.instructor.slice(0, MAX_TEXT_LENGTH));
  if (state.level) params.set("level", state.level);
  if (state.credits) params.set("credits", state.credits);
  if (state.openKey) params.set("open", state.openKey);
  return params.toString();
}

export function courseBrowseHref(state: CourseBrowseState): string {
  const query = courseBrowseQuery(state);
  return query ? `/courses?${query}` : "/courses";
}

function sessionStore(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Saved state for this tab, or null when nothing usable is saved. */
export function readSavedCourseBrowseState(): CourseBrowseState | null {
  try {
    const saved = sessionStore()?.getItem(COURSE_BROWSE_STORAGE_KEY);
    return saved === null || saved === undefined ? null : parseCourseBrowseState(new URLSearchParams(saved));
  } catch {
    return null;
  }
}

export function saveCourseBrowseState(state: CourseBrowseState): void {
  try {
    sessionStore()?.setItem(COURSE_BROWSE_STORAGE_KEY, courseBrowseQuery(state));
  } catch {
    // Storage can be full or blocked; the URL still carries the state.
  }
}

/**
 * State to show when Course Browse opens: the URL wins when it has settings,
 * then this tab's saved state, then the defaults.
 */
export function initialCourseBrowseState(search: string): CourseBrowseState {
  const params = new URLSearchParams(search);
  if (hasCourseBrowseParams(params)) return parseCourseBrowseState(params);
  return readSavedCourseBrowseState() ?? DEFAULT_COURSE_BROWSE_STATE;
}

/**
 * Called from Course Details before "Back to search". When this tab has no
 * saved browse state (for example, the page was opened from the planner in a
 * new tab), start Course Browse on the semester, campus and department of the
 * course being viewed instead of the defaults.
 */
export function rememberCourseBrowseContext(context: { termCode: string; campusCode: string; subject: string }): void {
  if (readSavedCourseBrowseState()) return;
  saveCourseBrowseState(parseCourseBrowseState(new URLSearchParams(context)));
}
