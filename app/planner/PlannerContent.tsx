"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { PlannedCourse, SemesterPlan, Term } from "./types";
import { conflicts, fetchCourses, hasUnknownMeetings, isAsynchronous, schedule, termCode, fallbackPublication, fetchPublishedTerms, latestReferenceTerm, termLabel, courseCanBeSelected, upsertCourse, normalizePlannedCourseCodes } from "./courseData";
import type { CourseResult, CourseSearchResult, PublicationInfo } from "./courseData";
import { checkSavedCourse } from "./savedCourseValidation";
import CachedCourseNotice from "@/components/CachedCourseNotice";
import WeeklySchedule from "./WeeklySchedule";
import CourseColorPicker from "./CourseColorPicker";
import EligibilityIndicator from "./EligibilityIndicator";
import useEligibilityHistory from "@/components/useEligibilityHistory";
import CourseEligibility from "@/components/CourseEligibility";
import InstructorRatings from "@/components/InstructorRatings";
import { evaluatePlannedCourseEligibility, unavailableHistory, type EligibilityHistory } from "@/lib/eligibilityService";
import { assignCourseColors, getCourseColorIndex, isCourseColorIndex } from "./courseColors";

import { getPlanValidationError, isSemesterPlanList, MAX_COURSES_PER_SEMESTER, MAX_SEMESTERS } from "./planValidation";
import { useUnsavedChangesWarning } from "@/components/NavigationGuard";
import { plannedCourseHref } from "@/lib/courseInfo";
import { fetchPlannerSubjects, matchingPlannerSections, plannerSearch } from "./courseSearch";
import DepartmentPicker from "./DepartmentPicker";
import type { PlannerTarget } from "@/lib/plannerNavigation";

const terms: Term[] = ["Spring", "Summer", "Fall"];
const maxAutomaticSaveRetries = 3;
const inputClass = "w-full rounded-lg border border-[#dce9df] bg-white px-3 py-2.5 text-sm text-[#102e25] outline-none focus:border-[#236a3c] focus:ring-2 focus:ring-[#236a3c]/20";
const primaryButton = "rounded-lg bg-[#0a2d26] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#174d2d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236a3c]";
const removeButton = "inline-flex min-h-10 items-center rounded-md px-2 py-1 text-xs sm:min-h-0 font-semibold text-[#a33d3d] transition hover:bg-[#fff0f0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a33d3d]";

function DismissNotification({ onDismiss, label }: { onDismiss: () => void; label: string }) {
  return (
    <button type="button" onClick={onDismiss} aria-label={label} title={label} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4">
        <path d="m6 6 12 12M18 6 6 18" />
      </svg>
    </button>
  );
}

function semesterKey(semester: Pick<SemesterPlan, "term" | "year">) {
  return `${semester.year}-${semester.term}`;
}

function sortSemesters(semesters: SemesterPlan[]) {
  return [...semesters].sort((a, b) => a.year - b.year || terms.indexOf(a.term) - terms.indexOf(b.term));
}

function sumCredits(courses: PlannedCourse[]) {
  return courses.reduce((total, course) => total + course.credits, 0);
}

function formatCredits(credits: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(credits);
}

function validateSemesterYear(term: Term, value: string, now = new Date()): string {
  const normalized = value.trim();
  if (!/^\d{4}$/.test(normalized)) return "Enter a valid four-digit year.";

  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Pacific/Honolulu", year: "numeric", month: "numeric" }).formatToParts(now);
  const currentYear = Number(parts.find((part) => part.type === "year")?.value);
  const currentMonth = Number(parts.find((part) => part.type === "month")?.value);
  const year = Number(normalized);
  const maxYear = currentYear + 5;

  if (year < currentYear) return "You cannot add a past semester.";
  if (year > maxYear) return `Choose a year no later than ${maxYear}.`;
  if (year === currentYear && ((term === "Spring" && currentMonth >= 6) || (term === "Summer" && currentMonth >= 9))) return "You cannot add a past semester.";
  return "";
}

function groupCourses(results: CourseResult[]) {
  const groups = new Map<string, CourseResult[]>();
  for (const course of results) {
    const sections = groups.get(course.code);
    if (sections) sections.push(course);
    else groups.set(course.code, [course]);
  }
  return Array.from(groups, ([code, sections]) => ({
    code,
    name: sections.find((section) => section.name)?.name || "Title unavailable",
    sections,
  }));
}

function CourseDetailsLink({ code, targetTerm, referenceTerm }: { code: string; targetTerm: string; referenceTerm?: string }) {
  const href = plannedCourseHref(code, targetTerm, referenceTerm);

  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Course details for ${code} (opens in a new tab)`} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#b7cdbd] px-3 py-2 text-xs font-semibold text-[#102e25] transition hover:bg-[#eaf4ed] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236a3c]">
      Course Details
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
        <path d="M15 3h6v6M21 3l-9 9" />
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      </svg>
    </a>
  );
}

function MeetingDetails({ course, showWarning = true }: { course: Pick<PlannedCourse, "meetings">; showWarning?: boolean }) {
  return (
    <div className="mt-2 space-y-2">
      {course.meetings.map((meeting, index) => {
        const asynchronous = isAsynchronous(meeting);
        const timing = schedule(meeting);
        const location = [meeting.building, meeting.room].filter(Boolean).join(" ");
        return (
          <div key={index}>
            <p className="text-sm font-semibold leading-relaxed text-[#102e25]">
              {asynchronous ? (/\bONLINE\b/i.test(location) ? "Online · Asynchronous" : "Asynchronous") : timing ? `${meeting.days} · ${meeting.startTime}–${meeting.endTime}` : [meeting.days, "Meeting time not listed"].filter(Boolean).join(" · ")}
            </p>
            {!asynchronous && location && <p className="mt-0.5 text-xs text-[#516f62]">{location}</p>}
          </div>
        );
      })}
      {showWarning && hasUnknownMeetings(course) && <p className="text-xs text-[#80590d]">Meeting times incomplete. Some conflicts cannot be checked.</p>}
    </div>
  );
}

type RemovalRequest =
  | { kind: "semester"; semesterKey: string; semesterLabel: string; courseCount: number }
  | { kind: "course"; semesterKey: string; semesterLabel: string; code: string };

function RemovalDialog({ request, onCancel, onConfirm }: { request: RemovalRequest; onCancel: () => void; onConfirm: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const isSemester = request.kind === "semester";
  const title = isSemester ? `Remove ${request.semesterLabel}?` : `Remove ${request.code}?`;
  const description = request.kind === "semester"
    ? request.courseCount === 0
      ? "This empty semester will be removed from your plan."
      : `This will remove the semester and all ${request.courseCount} planned ${request.courseCount === 1 ? "course" : "courses"} from your plan.`
    : `This course will be removed from your ${request.semesterLabel} plan.`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  function dismiss() {
    dialogRef.current?.close();
    onCancel();
  }

  function confirm() {
    dialogRef.current?.close();
    onConfirm();
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="removal-title" aria-describedby="removal-description" onCancel={(event) => { event.preventDefault(); dismiss(); }} className="fixed inset-0 m-auto max-h-[calc(100%_-_2rem)] w-[calc(100%_-_2rem)] max-w-[460px] overflow-y-auto rounded-[22px] border border-[#dce9df] bg-white p-0 text-[#102e25] shadow-[0_24px_80px_rgba(10,45,38,0.24)] backdrop:bg-[#0a2d26]/55">
      <div className="h-2 bg-[#0a2d26]" />
      <div className="p-6 sm:p-7">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-[#fff0f0] text-[#a33d3d]" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
            <path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" />
          </svg>
        </div>
        <h2 id="removal-title" className="text-xl font-extrabold tracking-tight sm:text-2xl">{title}</h2>
        <p id="removal-description" className="mt-3 text-sm leading-relaxed text-[#516f62]">{description} You can undo this immediately after removal.</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button ref={cancelRef} type="button" onClick={dismiss} className="rounded-lg border border-[#b7cdbd] px-4 py-2.5 text-sm font-bold text-[#102e25] transition hover:bg-[#eaf4ed] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236a3c]">Cancel</button>
          <button type="button" onClick={confirm} className="rounded-lg bg-[#a33d3d] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#852e2e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a33d3d]">{isSemester ? "Remove Semester" : "Remove Course"}</button>
        </div>
      </div>
    </dialog>
  );
}

type SemesterCardProps = {
  semester: SemesterPlan;
  initialCourse?: string;
  history: EligibilityHistory;
  onAddCourse: (course: PlannedCourse, replaceScheduled?: boolean) => string;
  onRemoveCourse: (code: string) => void;
  onChangeColor: (code: string, colorIndex: number) => void;
  onRemoveSemester: () => void;
};

function SemesterCard({ semester, initialCourse, history, onAddCourse, onRemoveCourse, onRemoveSemester, onChangeColor }: SemesterCardProps) {
  const [error, setError] = useState("");
  const [selectionError, setSelectionError] = useState("");
  const [searchInput, setSearchInput] = useState(() => ({ subject: initialCourse?.split(" ")[0] ?? "", value: initialCourse ?? "", expand: false, browseAll: false }));
  const searchVersion = useRef(0);
  const [departmentList, setDepartmentList] = useState<{ term: string; codes: string[]; cachedAt: string | null; failed: boolean } | null>(null);
  const [departmentAttempt, setDepartmentAttempt] = useState(0);
  const [results, setResults] = useState<CourseResult[]>([]);
  const [searched, setSearched] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [expandedCourses, setExpandedCourses] = useState<string[]>([]);
  const [expandedPlannedCode, setExpandedPlannedCode] = useState<string | null>(null);
  const scrollToCourse = useRef<string | null>(null);
  const key = semesterKey(semester);

  const targetTerm = termCode(semester);
  const [publicationInfo, setPublicationInfo] = useState<PublicationInfo>(fallbackPublication);
  const [checking, setChecking] = useState(true);
  const [resultMode, setResultMode] = useState<"published" | "reference">("published");
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [validation, setValidation] = useState<{ key: string; results: Record<string, CourseSearchResult | null> }>({ key: "", results: {} });
  const [searchCompleteLive, setSearchCompleteLive] = useState(false);
  const savedSubjects = [...new Set(semester.courses.map((course) => course.code.split(" ")[0]))].sort().join("|");
  const validationKey = `${targetTerm}:${savedSubjects}:${validationAttempt}`;
  const validationPending = validation.key !== validationKey;
  const provisionalCodes = semester.courses.filter((course) => course.status === "provisional").map((course) => course.code).sort().join("|");
  const hasProvisional = provisionalCodes.length > 0;
  const published = publicationInfo.terms.includes(targetTerm);
  const selectedCourse = semester.courses.find((course) => course.code === expandedPlannedCode);
  const atCourseLimit = semester.courses.length >= MAX_COURSES_PER_SEMESTER;

  if (expandedPlannedCode !== null && !selectedCourse) {
    setExpandedPlannedCode(null);
  }

  function togglePlannedCourse(code: string, fromSchedule = false) {
    const nextCode = expandedPlannedCode === code ? null : code;
    scrollToCourse.current = fromSchedule ? nextCode : null;
    setExpandedPlannedCode(nextCode);
  }

  useEffect(() => {
    if (!expandedPlannedCode || scrollToCourse.current !== expandedPlannedCode) return;
    scrollToCourse.current = null;
    const details = document.getElementById(`${key}-${encodeURIComponent(expandedPlannedCode)}-planned-details`);
    details?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [expandedPlannedCode, key]);

  useEffect(() => {
    let active = true;
    void fetchPublishedTerms().then((info) => {
      if (!active) return;
      setPublicationInfo(info);
      setChecking(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (checking || !published || !savedSubjects) return;
    let active = true;
    const subjects = savedSubjects.split("|");
    void Promise.all(subjects.map(async (subject) => {
      try {
        return [subject, await fetchCourses(targetTerm, subject, true)] as const;
      } catch {
        return [subject, null] as const;
      }
    })).then((entries) => {
      if (active) setValidation({ key: validationKey, results: Object.fromEntries(entries) });
    });
    return () => { active = false; };
  }, [checking, published, savedSubjects, targetTerm, validationKey]);

  function savedCheck(course: PlannedCourse) {
    return checkSavedCourse(course, !published || validationPending ? null : validation.results[course.code.split(" ")[0]], targetTerm);
  }

  const referenceTerm = latestReferenceTerm(publicationInfo);

  const sourceTerm = published ? targetTerm : referenceTerm;
  const currentDepartments = departmentList?.term === sourceTerm ? departmentList : null;
  const departmentFailed = currentDepartments?.failed === true;
  const departmentOptions = [...new Set([...(currentDepartments?.codes ?? []), ...(searchInput.subject ? [searchInput.subject] : [])])].sort();

  useEffect(() => {
    if (checking) return;
    let active = true;
    void fetchPlannerSubjects(sourceTerm).then((data) => {
      if (active) setDepartmentList({ term: sourceTerm, ...data, failed: false });
    }).catch(() => {
      if (active) setDepartmentList({ term: sourceTerm, codes: [], cachedAt: null, failed: true });
    });
    return () => { active = false; };
  }, [checking, sourceTerm, departmentAttempt]);

  function updateSearch(value: string, expand = false, subject = searchInput.subject, browseAll = false) {
    searchVersion.current += 1;
    setSearchInput({ subject, value, expand, browseAll });
    setResults([]);
    setCachedAt(null);
    setSearchCompleteLive(false);
    setExpandedCourses([]);
    setSearched(false);
    setError("");
    setSelectionError("");
    setLoading((browseAll || Boolean(value.trim())) && plannerSearch(subject, value, expand) !== null);
  }

  useEffect(() => {
    const match = plannerSearch(searchInput.subject, searchInput.value, searchInput.expand);
    if (checking || !match || (!searchInput.browseAll && !searchInput.value.trim())) return;

    const version = searchVersion.current;
    let active = true;
    const isCurrent = () => active && version === searchVersion.current;
    const timer = window.setTimeout(async () => {
      if (!isCurrent()) return;
      setLoading(true);
      setError("");
      const { subject, number } = match;
      const mode = published ? "published" : "reference";
      const sourceTerm = published ? targetTerm : referenceTerm;
      try {
        const response = await fetchCourses(sourceTerm, subject, searchInput.expand);
        const { courses, cachedAt, completeLive } = response;
        if (!isCurrent()) return;
        const matching = matchingPlannerSections(courses, match);
        setResultMode(mode);
        setResults(matching);
        setCachedAt(cachedAt);
        setSearchCompleteLive(completeLive);
        setSearched(true);
        if (searchInput.expand && number && mode === "published") {
          const code = `${subject} ${number}`;
          if (matching.length) setExpandedCourses([code]);
        }
      } catch (error) {
        if (isCurrent()) setError(error instanceof Error ? error.message : "Unable to retrieve courses.");
      } finally {
        if (isCurrent()) setLoading(false);
      }
    }, searchInput.expand ? 0 : 400);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchInput, checking, published, targetTerm, referenceTerm]);

  function selectCourse(course: CourseResult) {
    if (!published || resultMode !== "published" || course.termCode !== targetTerm || course.credits === null) return;
    const candidate = { ...course, description: results.find((section) => section.code === course.code && section.description?.trim())?.description ?? course.description, credits: course.credits };
    const existing = semester.courses.find((item) => item.code === candidate.code);
    const replacing = existing?.status === "scheduled" && searchInput.expand && searchCompleteLive;
    if (replacing && !candidate.name.trim()) return;
    if (!courseCanBeSelected(semester.courses, candidate, replacing)) return;
    const message = onAddCourse(candidate, replacing);
    setSelectionError(message);
    if (!message) {
      if (replacing) updateSearch("", false, "");
      setValidationAttempt((attempt) => attempt + 1);
    }
  }

  function selectProvisional(sections: CourseResult[]) {
    if (published || resultMode !== "reference") return;
    const first = sections[0];
    if (first.credits === null || !sections.every((section) => section.credits === first.credits)) return;
    const candidate: PlannedCourse = {
      status: "provisional", termCode: targetTerm, referenceTermCode: first.termCode,
      code: first.code, name: sections.find((section) => section.name)?.name || "Title unavailable",
      description: sections.find((section) => section.description?.trim())?.description,
      credits: first.credits, crn: null, section: null, instructors: [], meetings: [],
    };
    if (courseCanBeSelected(semester.courses, candidate)) setSelectionError(onAddCourse(candidate));
  }

  function chooseSection(code: string) {
    if (published && !checking) updateSearch(code, true, code.split(" ")[0]);
  }

  return (
    <div className={`grid min-w-0 items-start gap-6 ${published ? "lg:col-span-2 lg:grid-cols-2" : ""}`}>
    <section id={`semester-${key}`} aria-labelledby={`${key}-title`} className="min-w-0 overflow-hidden rounded-[24px] border border-[#dce9df] bg-white shadow-[0_12px_30px_rgba(22,62,43,0.06)]">
      <div className={`h-2 ${hasProvisional || !published ? "bg-[#b9a16d]" : "bg-[#0a2d26]"}`} />
      <div className="p-6 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id={`${key}-title`} className="text-2xl font-extrabold tracking-tight">{semester.term} {semester.year}</h2>
            <p className="mt-1 text-sm font-semibold text-[#516f62]">
              {semester.courses.length} {semester.courses.length === 1 ? "course" : "courses"} · {formatCredits(sumCredits(semester.courses))} {hasProvisional ? "estimated credits" : "credits"}
            </p>
          </div>
          <button type="button" className={removeButton} onClick={onRemoveSemester}>
            Remove semester
          </button>
        </div>
        <div className="mt-4 h-1 w-14 rounded-full bg-[#64b66a]" aria-hidden="true" />

        {(!published || hasProvisional) && (
          <div className="mt-4 rounded-xl border border-[#e5ddc9] bg-[#faf7ef] px-4 py-3 text-sm text-[#79663f]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">{published ? "Choose your sections" : "Planning ahead"}</p>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <p>{published ? "Schedule available" : "Schedule not confirmed yet"}</p>
              <details className="group">
                <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-sm font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#79663f] [&::-webkit-details-marker]:hidden">
                  How it works
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 transition-transform group-open:rotate-180"><path d="m6 9 6 6 6-6" /></svg>
                </summary>
                <div className="mt-2 max-w-prose space-y-2 leading-relaxed">
                  <p>{published ? "Your planned courses are kept. Choose a section for each course when available to confirm credits and check for time conflicts." : "You can plan courses using the latest available information. Offerings and credits may change. When this semester's schedule is confirmed, you can choose sections and check for time conflicts."}</p>
                  {!checking && !publicationInfo.complete && <p>Schedule publication could not be fully verified. Using the last confirmed information.</p>}
                </div>
              </details>
            </div>
          </div>
        )}
        {published && semester.courses.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#516f62]">
            <p role="status">{checking || validationPending ? "Checking saved course sections…" : "Saved sections checked. Changes require your confirmation."}</p>
            <button type="button" disabled={checking || validationPending} onClick={() => { if (searchInput.expand) updateSearch(searchInput.value, true); setValidationAttempt((attempt) => attempt + 1); }} className="min-h-10 font-bold text-[#236a3c] underline sm:min-h-0 disabled:opacity-50">Recheck saved sections</button>
          </div>
        )}
        {semester.courses.length === 0 ? (
          <p className="mt-5 rounded-xl bg-[#f5faf5] px-4 py-5 text-sm text-[#516f62]">No courses planned for this semester yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-[#e5eee7]">
            {semester.courses.map((course) => {
              const expanded = expandedPlannedCode === course.code;
              const check = savedCheck(course);
              const detailsId = `${key}-${encodeURIComponent(course.code)}-planned-details`;
              return (
                <li key={course.code} className="py-2">
                  <div className={`rounded-xl border p-2 ${expanded ? "border-[#dce9df] bg-[#f5faf5]" : "border-transparent"}`}>
                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
                      <button type="button" aria-expanded={expanded} aria-controls={detailsId} aria-label={`${expanded ? "Hide" : "Show"} planned information for ${course.code}`} onClick={() => togglePlannedCourse(course.code)} className="flex min-w-0 flex-1 basis-full items-center sm:basis-0 gap-3 rounded-lg px-2 py-2 text-left transition hover:bg-[#f5faf5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236a3c]">
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`h-5 w-5 shrink-0 text-[#236a3c] transition-transform ${expanded ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" /></svg>
                        <span className="min-w-0 break-words">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-bold">{course.code}</span>
                            <EligibilityIndicator result={evaluatePlannedCourseEligibility(course, history)} />
                          </span>
                          {course.name && <span className="mt-0.5 block text-sm text-[#516f62]">{course.name}</span>}
                          {published && course.status === "provisional" && <span className="mt-1 block text-xs font-semibold text-[#79663f]">Section not selected</span>}
                        </span>
                      </button>
                      <div className="ml-auto flex shrink-0 items-center gap-1 sm:ml-0">
                        <CourseDetailsLink code={course.code} targetTerm={course.termCode} referenceTerm={course.status === "provisional" ? course.referenceTermCode : undefined} />
                        {published && course.status === "scheduled" && <CourseColorPicker code={course.code} colorIndex={getCourseColorIndex(course)} onChange={(colorIndex) => onChangeColor(course.code, colorIndex)} />}
                      </div>
                    </div>
                    {!checking && (!published || !validationPending) && course.status === "scheduled" && check.status !== "current" && (
                      <div role="status" className="mx-2 mt-2 rounded-lg border border-[#e5ddc9] bg-[#faf7ef] px-3 py-2 text-xs text-[#79663f]">
                        <p className="font-bold">{check.status === "missing" ? "Saved section no longer listed" : check.status === "changed" ? "Saved section information changed" : "Saved section could not be verified"}</p>
                        {check.changes && <p>Changed: {check.changes.join(", ")}.</p>}
                        <p>Your saved details and schedule are kept until you choose an update. {check.status === "unverified" && "Live, complete course data is needed to confirm availability."}</p>
                      </div>
                    )}
                    <div id={detailsId} hidden={!expanded} className="mx-2 mt-2 border-t border-[#dce9df] px-2 pb-2 pt-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 break-words">
                          <p className="text-xs font-semibold text-[#516f62]">{formatCredits(course.credits)} {course.status === "provisional" ? "estimated credits" : course.credits === 1 ? "credit" : "credits"}</p>
                          {course.status === "scheduled" ? (
                            <>
                              <p className="mt-2 text-sm font-bold">{course.instructors.length > 0 ? <InstructorRatings names={course.instructors} campusCode="MAN" /> : "Instructor not listed"}</p>
                              <MeetingDetails course={course} />
                              <p className="mt-2 text-xs text-[#516f62]">CRN {course.crn}{course.section && ` · Section ${course.section}`}</p>
                              {published && <button type="button" disabled={checking} onClick={() => chooseSection(course.code)} className="mt-2 text-sm font-bold text-[#236a3c] underline disabled:opacity-50">{check.status === "changed" ? "Review / change section" : "Change section"}</button>}
                            </>
                          ) : published ? (
                            <div className="mt-2 space-y-1">
                              <p className="text-xs text-[#79663f]">{check.status === "available" ? "Sections available" : check.status === "missing" ? "No sections available yet" : "Section availability not confirmed"}</p>
                              <button type="button" disabled={checking} onClick={() => chooseSection(course.code)} className="text-sm font-bold text-[#236a3c] underline disabled:opacity-50">Select Section</button>
                            </div>
                          ) : null}
                        </div>
                        <button type="button" aria-label={`Remove ${course.code} from ${semester.term} ${semester.year}`} className={removeButton} onClick={() => onRemoveCourse(course.code)}>Remove</button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="mt-5 rounded-xl border border-[#e3ede6] bg-[#f9fcf9] p-4">
          <h3 className="mb-3 text-sm font-bold">Find a course</h3>
          <div className="grid items-start gap-3 sm:grid-cols-2">
            {departmentFailed ? (
              <label className="block min-w-0 text-sm font-semibold text-[#516f62]">
                Department code
                <input value={searchInput.subject} onChange={(event) => updateSearch(searchInput.value, false, event.target.value.toUpperCase())} disabled={checking} maxLength={10} placeholder="e.g. ICS" className={`${inputClass} mt-1`} />
              </label>
            ) : (
              <DepartmentPicker key={sourceTerm} value={searchInput.subject} options={departmentOptions} disabled={checking || !currentDepartments} onChange={(subject) => updateSearch(searchInput.subject ? "" : searchInput.value, false, subject)} fieldClass={inputClass} />
            )}
            <label className="block min-w-0 text-sm font-semibold text-[#516f62]">
              Course number or title
              <input type="search" value={searchInput.value} onChange={(event) => updateSearch(event.target.value)} disabled={checking} placeholder="Search courses..." maxLength={100} className={`${inputClass} mt-1`} />
            </label>
          </div>
          {!checking && searchInput.subject && !searchInput.value.trim() && !searchInput.browseAll && <button type="button" disabled={!plannerSearch(searchInput.subject, "")} onClick={() => updateSearch("", false, searchInput.subject, true)} className="mt-2 min-h-10 text-xs font-semibold text-[#236a3c] underline underline-offset-2 disabled:opacity-50">Browse all courses in department</button>}
          {departmentFailed && <p className="mt-2 text-xs text-[#80590d]">Departments could not be loaded. Enter a department code manually or <button type="button" className="font-semibold underline" onClick={() => { setDepartmentList(null); setDepartmentAttempt((attempt) => attempt + 1); }}>retry loading departments</button>.</p>}
          {currentDepartments?.cachedAt && <CachedCourseNotice cachedAt={currentDepartments.cachedAt} subjectList className="mt-3" />}
          {!published && !checking && <p className="mt-2 text-xs text-[#516f62]">Departments and courses are based on {termLabel(referenceTerm)} reference offerings.</p>}
          {atCourseLimit && <p className="mt-2 text-sm text-[#79663f]">A semester can contain up to {MAX_COURSES_PER_SEMESTER} courses. Remove a course to add another.</p>}
          {selectionError && <div role="alert" className="mt-2 flex items-center gap-2 text-sm text-[#a33d3d]"><DismissNotification onDismiss={() => setSelectionError("")} label="Dismiss course validation message" /><span>{selectionError}</span></div>}
          {(checking || loading) && <p role="status" className="mt-2 text-sm text-[#516f62]">{checking ? "Checking schedule..." : "Searching..."}</p>}
          {!checking && !searchInput.subject && !plannerSearch("", searchInput.value) && <p className="mt-2 text-xs text-[#516f62]">Select a department to search by number or title, or enter a full course code such as ICS 314.</p>}
          {error && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[#a33d3d]"><p role="alert">{error}</p><button type="button" onClick={() => updateSearch(searchInput.value, searchInput.expand, searchInput.subject, searchInput.browseAll)} className="font-semibold underline underline-offset-2">Retry</button></div>}
          {searched && !loading && !error && cachedAt && <CachedCourseNotice cachedAt={cachedAt} className="mt-3" />}
          {searched && searchInput.expand && resultMode === "published" && !searchCompleteLive && semester.courses.some((course) => course.status === "scheduled" && course.code === searchInput.value) && <p role="status" className="mt-3 text-sm text-[#79663f]">Live, complete course data is required to replace a saved section. Try again when current data is available.</p>}
          {searched && results.length === 0 && <p role="status" className="mt-3 text-sm text-[#516f62]">{resultMode === "reference" ? "No matching courses found in the reference schedule." : searchCompleteLive ? "No matching sections returned for this published semester." : "No matching sections could be confirmed with the available data."}</p>}
        </div>
        {results.length > 0 && (
          <div className="mt-4 max-h-[480px] space-y-3 overflow-y-auto rounded-xl" aria-label="Matching courses">
            {groupCourses(results).map(({ code, name, sections }) => {
              const existing = semester.courses.find((item) => item.code === code);
              const planned = Boolean(existing);
              const commonCredits = sections[0].credits;
              const sameCredits = sections.every((section) => section.credits === commonCredits);
              const creditSummary = sameCredits
                ? commonCredits === null ? "Credits unavailable" : `${formatCredits(commonCredits)} ${resultMode === "reference" ? "est. " : ""}${commonCredits === 1 ? "credit" : "credits"}`
                : resultMode === "reference" ? "Reference credits vary" : "Credits listed by section";
              const sectionList = (
                <div className="space-y-2">
                  {sections.map((course) => {
                    const replacing = existing?.status === "scheduled" && searchInput.expand && searchCompleteLive;
                    const sameSection = existing?.status === "scheduled" && existing.crn === course.crn;
                    const unchanged = sameSection && checkSavedCourse(existing, { courses: results, cachedAt, completeLive: searchCompleteLive }, targetTerm).status === "current";
                    const duplicate = (existing?.status === "scheduled" && (!replacing || unchanged)) || semester.courses.some((item) => item.code !== course.code && item.crn === course.crn);
                    const overlapping = semester.courses.filter((item) => item.code !== course.code && conflicts(item, course));
                    const unknown = hasUnknownMeetings(course);
                    const unknownPlanned = semester.courses.filter((item) => item.code !== course.code && item.status === "scheduled" && hasUnknownMeetings(item));
                    const awaitingSections = semester.courses.filter((item) => item.code !== course.code && item.status === "provisional");
                    const hasFixedMeeting = course.meetings.some((meeting) => schedule(meeting) !== null);
                    const needsConflictCheck = unknown || hasFixedMeeting;
                    const blocked = duplicate || overlapping.length > 0 || course.credits === null || (replacing && !course.name.trim()) || (atCourseLimit && !existing);
                    return (
                      <div key={course.crn} className="rounded-lg border border-[#e3ede6] bg-[#f9fcf9] p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-base font-bold leading-snug">{course.instructors.length > 0 ? <InstructorRatings names={course.instructors} campusCode="MAN" /> : "Instructor not listed"}</p>
                            <MeetingDetails course={course} showWarning={false} />
                            <p className="mt-2 text-xs text-[#516f62]">{course.section ? `Section ${course.section} · ` : ""}CRN {course.crn}{!sameCredits && ` · ${course.credits === null ? "Credits unavailable" : `${formatCredits(course.credits)} cr.`}`}</p>
                          </div>
                          <button type="button" aria-label={`${replacing && !unchanged ? sameSection ? "Update" : "Replace" : "Add"} ${course.code}, CRN ${course.crn}`} disabled={blocked} onClick={() => selectCourse(course)} className={`${primaryButton} shrink-0 disabled:cursor-not-allowed disabled:opacity-40`}>{duplicate && sameSection ? "Added" : replacing ? sameSection ? "Update Section" : "Replace Section" : existing?.status === "provisional" ? "Select Section" : "Add"}</button>
                        </div>
                        {existing && (existing.status === "provisional" || replacing) && course.credits !== null && existing.credits !== course.credits && <p className="mt-2 text-xs font-semibold text-[#80590d]">Credits changed from {formatCredits(existing.credits)} to {formatCredits(course.credits)}.</p>}
                        {overlapping.length > 0 && !duplicate && <p className="mt-2 text-sm font-semibold text-[#a33d3d]">Time conflict with {overlapping.map((item) => item.code).join(", ")}.</p>}
                        {course.credits === null && <p className="mt-2 text-sm text-[#a33d3d]">A single valid credit value is required before adding this section.</p>}
                        {unknown && !blocked && <p className="mt-2 text-xs text-[#80590d]">Meeting times for this section are incomplete. Some conflicts cannot be checked.</p>}
                        {needsConflictCheck && unknownPlanned.length > 0 && !blocked && <p className="mt-2 text-xs text-[#80590d]">Cannot fully check conflicts with {unknownPlanned.map((item) => item.code).join(", ")}: meeting times are incomplete.</p>}
                        {needsConflictCheck && awaitingSections.length > 0 && !blocked && <p className="mt-2 text-xs text-[#80590d]">Select sections for {awaitingSections.map((item) => item.code).join(", ")} to finish checking conflicts.</p>}
                      </div>
                    );
                  })}
                </div>
              );
              const heading = (
                <span className="block min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-bold">{code}</span>
                    <EligibilityIndicator result={evaluatePlannedCourseEligibility({ code, description: sections.find((section) => section.description?.trim())?.description }, history)} />
                  </span>
                  <span className="block text-sm text-[#516f62]">{name}</span>
                  <span className="mt-1 block text-xs font-semibold text-[#516f62]">{creditSummary}{resultMode === "published" && sections.length === 1 && " · 1 section"}{planned && " · Already planned"}</span>
                </span>
              );
              const expanded = expandedCourses.includes(code);
              const multipleSections = sections.length > 1;
              const sectionsId = `${key}-${encodeURIComponent(code)}-sections`;
              if (resultMode === "reference") return (
                <article key={code} className="rounded-xl border border-[#dce9df] bg-white p-4">
                  <div className="flex flex-wrap items-center gap-3">{heading}<CourseDetailsLink code={code} targetTerm={targetTerm} referenceTerm={sections[0].termCode} /></div>
                  <div className="mt-3 flex items-center justify-end gap-3 border-t border-[#e3ede6] pt-3">
                    {(!sameCredits || commonCredits === null) && <p className="mr-auto text-xs text-[#79663f]">Credits need confirmation.</p>}
                    <button type="button" disabled={planned || !sameCredits || commonCredits === null || atCourseLimit} onClick={() => selectProvisional(sections)} className={`${primaryButton} shrink-0 disabled:cursor-not-allowed disabled:opacity-40`}>{planned ? "Added" : "Add to plan"}</button>
                  </div>
                </article>
              );
              return (
                <article key={code} className="rounded-xl border border-[#dce9df] bg-white">
                  <div className="flex flex-wrap items-center gap-3 p-4">
                    {heading}
                    <CourseDetailsLink code={code} targetTerm={sections[0].termCode} />
                  </div>
                  {multipleSections && (
                    <button type="button" aria-expanded={expanded} aria-controls={sectionsId} aria-label={`${expanded ? "Hide" : "View"} ${sections.length} sections for ${code}`} onClick={() => setExpandedCourses((current) => current.includes(code) ? current.filter((item) => item !== code) : [...current, code])} className={`flex w-full items-center justify-between gap-3 border-t border-[#e3ede6] bg-[#f5faf5] px-4 py-3 text-left text-sm font-bold text-[#236a3c] transition hover:bg-[#eaf4ed] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#236a3c] ${expanded ? "" : "rounded-b-xl"}`}>
                      <span>{expanded ? "Hide" : "View"} {sections.length} sections</span>
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`h-5 w-5 shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`}>
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  )}
                  <div id={sectionsId} hidden={multipleSections && !expanded} className="border-t border-[#e3ede6] p-3">{sectionList}</div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
    {published && (
      <WeeklySchedule semester={semester} selectedCode={selectedCourse?.status === "scheduled" ? selectedCourse.code : null} onSelect={(code) => togglePlannedCourse(code, true)} />
    )}
    </div>
  );
}

export default function PlannerContent({ target = null }: { target?: PlannerTarget | null }) {
  const historyState = useEligibilityHistory();
  const history = historyState.status === "signed_in" ? historyState.history : unavailableHistory;
  const [semesters, setSemesters] = useState<SemesterPlan[]>([]);
  const [planReady, setPlanReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "error">("saved");
  const [saveError, setSaveError] = useState("");
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [persistedSnapshot, setPersistedSnapshot] = useState("");
  const latestPlanRef = useRef<SemesterPlan[]>([]);
  const lastSavedPlanRef = useRef("");
  const saveInProgressRef = useRef(false);
  const saveRetriesRef = useRef({ snapshot: "", count: 0 });
  const [undo, setUndo] = useState<{ plan: SemesterPlan[]; label: string } | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<RemovalRequest | null>(null);
  const [term, setTerm] = useState<Term>(target?.term ?? "Spring");
  const [year, setYear] = useState(target ? String(target.year) : "");
  const targetKey = target ? semesterKey(target) : null;
  const hasTarget = targetKey !== null && semesters.some((item) => semesterKey(item) === targetKey);
  const scrolledTarget = useRef<string | null>(null);
  useEffect(() => {
    if (!planReady || !targetKey) return;
    const id = hasTarget ? `semester-${targetKey}` : "add-semester-title";
    if (scrolledTarget.current === id) return;
    scrolledTarget.current = id;
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [planReady, targetKey, hasTarget]);
  const [error, setError] = useState("");
  const [planEditError, setPlanEditError] = useState("");
  const totalCourses = semesters.reduce((total, semester) => total + semester.courses.length, 0);
  const totalCredits = semesters.reduce((total, semester) => total + sumCredits(semester.courses), 0);
  const hasEstimates = semesters.some((semester) => semester.courses.some((course) => course.status === "provisional"));
  const planHasUnsavedChanges = planReady && JSON.stringify(semesters) !== persistedSnapshot;
  useUnsavedChangesWarning(planHasUnsavedChanges || saveStatus === "saving");

  useEffect(() => {
    let active = true;

    void fetch("/api/planner", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(response.status === 401 ? "Your session has expired. Sign in again." : "Unable to load your course plan. Please try again.");
        }

        const payload: unknown = await response.json();
        if (
          typeof payload !== "object" ||
          payload === null ||
          !("semesters" in payload) ||
          !isSemesterPlanList(payload.semesters)
        ) {
          throw new Error("Your saved course plan has an invalid format.");
        }

        if (!active) return;
        const loadedPlan = sortSemesters(payload.semesters.map((semester) => ({
          ...semester,
          courses: assignCourseColors(normalizePlannedCourseCodes(semester.courses)),
        })));
        latestPlanRef.current = loadedPlan;
        lastSavedPlanRef.current = JSON.stringify(loadedPlan);
        setPersistedSnapshot(lastSavedPlanRef.current);
        setSemesters(loadedPlan);
        setSaveStatus("saved");
        setPlanReady(true);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : "Unable to load your course plan. Please try again.");
      });

    return () => { active = false; };
  }, [loadAttempt]);

  useEffect(() => {
    latestPlanRef.current = semesters;
  }, [semesters]);

  useEffect(() => {
    if (!planReady) return;

    const snapshot = JSON.stringify(semesters);
    if (snapshot === lastSavedPlanRef.current) return;

    const timer = window.setTimeout(() => {
      if (saveInProgressRef.current) return;
      saveInProgressRef.current = true;
      setSaveStatus("saving");
      setSaveError("");

      void (async () => {
        let pendingPlan = semesters;
        let pendingSnapshot = snapshot;
        try {
          while (pendingSnapshot !== lastSavedPlanRef.current) {
            const response = await fetch("/api/planner", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ semesters: pendingPlan }),
            });

            if (!response.ok) {
              throw new Error(response.status === 401 ? "Your session has expired. Sign in again." : "Unable to save your course plan. Please try again.");
            }

            lastSavedPlanRef.current = pendingSnapshot;
            setPersistedSnapshot(pendingSnapshot);
            saveRetriesRef.current = { snapshot: pendingSnapshot, count: 0 };
            pendingPlan = latestPlanRef.current;
            pendingSnapshot = JSON.stringify(pendingPlan);
          }
          setSaveStatus("saved");
        } catch (error) {
          setSaveStatus("error");
          setSaveError(error instanceof Error ? error.message : "Unable to save your course plan. Please try again.");
        } finally {
          saveInProgressRef.current = false;
          const latestSnapshot = JSON.stringify(latestPlanRef.current);
          if (latestSnapshot !== lastSavedPlanRef.current) {
            if (saveRetriesRef.current.snapshot !== latestSnapshot) {
              saveRetriesRef.current = { snapshot: latestSnapshot, count: 0 };
            }
            if (saveRetriesRef.current.count < maxAutomaticSaveRetries) {
              saveRetriesRef.current.count += 1;
              setSaveAttempt((attempt) => attempt + 1);
            }
          }
        }
      })();
    }, 400);

    return () => window.clearTimeout(timer);
  }, [semesters, planReady, saveAttempt]);

  if (!planReady) {
    return (
      <main className="w-full flex-1 bg-[#f0f6f1] text-[#102e25]">
        <section className="mx-auto w-full max-w-[1440px] px-6 py-12 sm:px-8 lg:px-16">
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Course Planner</h1>
          {loadError ? (
            <div className="mt-5 rounded-xl border border-[#e5c4c4] bg-white p-5 text-sm text-[#a33d3d]">
              <p role="alert">{loadError}</p>
              <button type="button" onClick={() => { setLoadError(""); setLoadAttempt((attempt) => attempt + 1); }} className="mt-3 font-bold underline">Retry</button>
            </div>
          ) : (
            <p role="status" className="mt-5 text-sm text-[#516f62]">Loading your course plan...</p>
          )}
        </section>
      </main>
    );
  }

  function applyPlan(nextPlan: SemesterPlan[]): string {
    const validationError = getPlanValidationError(nextPlan);
    if (validationError) return validationError;

    setSemesters(nextPlan);
    setPlanEditError("");
    return "";
  }

  function addSemester(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedYear = Number(year);

    const validationError = validateSemesterYear(term, year);
    if (validationError) {
      setError(validationError);
      return;
    }

    if (semesters.some((semester) => semester.term === term && semester.year === parsedYear)) {
      setError("This semester is already in your plan.");
      return;
    }

    const planError = applyPlan(sortSemesters([...semesters, { term, year: parsedYear, courses: [] }]));
    setError(planError);
    if (!planError) setUndo(null);
  }

  function addCourse(key: string, course: PlannedCourse, replaceScheduled = false) {
    const semester = semesters.find((item) => semesterKey(item) === key);
    if (!semester || course.termCode !== termCode(semester) || !courseCanBeSelected(semester.courses, course, replaceScheduled)) return "This section cannot be selected. Check for conflicts or duplicate courses.";
    const nextPlan = semesters.map((semester) => semesterKey(semester) === key && course.termCode === termCode(semester)
      ? { ...semester, courses: assignCourseColors(upsertCourse(semester.courses, course, replaceScheduled)) }
      : semester);
    const validationError = applyPlan(nextPlan);
    if (!validationError) setUndo(null);
    return validationError;
  }

  function changeCourseColor(key: string, code: string, colorIndex: number) {
    if (!isCourseColorIndex(colorIndex)) return;
    const update = (plan: SemesterPlan[]) => plan.map((semester) => semesterKey(semester) === key
      ? { ...semester, courses: semester.courses.map((course) => course.code === code && course.status === "scheduled" ? { ...course, colorIndex } : course) }
      : semester);
    const validationError = applyPlan(update(semesters));
    if (validationError) {
      setPlanEditError(validationError);
      return;
    }
    setUndo((current) => current ? { ...current, plan: update(current.plan) } : null);
  }

  function removeCourse(key: string, code: string) {
    const course = semesters.find((semester) => semesterKey(semester) === key)?.courses.find((item) => item.code === code);
    if (!course) return;
    const validationError = applyPlan(semesters.map((semester) => semesterKey(semester) === key
      ? { ...semester, courses: semester.courses.filter((course) => course.code !== code) }
      : semester));
    if (validationError) {
      setPlanEditError(validationError);
      return;
    }
    setUndo({ plan: semesters, label: `Removed ${course.code}.` });
  }

  function removeSemester(key: string) {
    const semester = semesters.find((item) => semesterKey(item) === key);
    if (!semester) return;
    const validationError = applyPlan(semesters.filter((semester) => semesterKey(semester) !== key));
    if (validationError) {
      setPlanEditError(validationError);
      return;
    }
    setUndo({ plan: semesters, label: `Removed ${semester.term} ${semester.year}.` });
  }

  function confirmRemoval() {
    if (!pendingRemoval) return;
    if (pendingRemoval.kind === "semester") removeSemester(pendingRemoval.semesterKey);
    else removeCourse(pendingRemoval.semesterKey, pendingRemoval.code);
    setPendingRemoval(null);
  }

  const stats = [
    { label: "Planned Semesters", value: semesters.length },
    { label: "Planned Courses", value: totalCourses },
    { label: hasEstimates ? "Planned Credits (Estimated)" : "Planned Credits", value: formatCredits(totalCredits) },
  ];

  return (
    <main className="w-full flex-1 bg-[#f0f6f1] text-[#102e25]">
      <section className="border-b border-[#dce9df] bg-[#f9fcf9]">
        <div className="mx-auto w-full max-w-[1440px] px-6 py-12 sm:px-8 sm:py-14 lg:px-16">
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Course Planner</h1>
          <p className="mt-3 max-w-[720px] text-base leading-relaxed text-[#516f62] sm:text-lg">
            Organize your upcoming semesters and keep track of the courses you plan to take.
          </p>
          <CourseEligibility state={historyState} />
        </div>
      </section>

      <div className="mx-auto w-full max-w-[1440px] px-6 pb-20 pt-10 sm:px-8 lg:px-16 lg:pb-24">
        <section aria-label="Plan summary" className="grid gap-4 sm:grid-cols-3">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-[20px] border border-[#dce9df] bg-white px-6 py-5 shadow-[0_10px_25px_rgba(22,62,43,0.05)]">
              <p className="text-3xl font-extrabold leading-none">{stat.value}</p>
              <p className="mt-2 text-sm font-semibold text-[#516f62]">{stat.label}</p>
            </div>
          ))}
        </section>

        <section aria-labelledby="add-semester-title" className="mt-7 rounded-[24px] border border-[#dce9df] bg-white p-6 shadow-[0_12px_30px_rgba(22,62,43,0.06)] sm:p-8">
          <h2 id="add-semester-title" className="text-2xl font-extrabold tracking-tight">Add a Semester</h2>
          {target && !hasTarget && <p className="mt-3 text-sm text-[#516f62]">Add {target.term} {target.year}{target.course ? ` to search for ${target.course}` : " to open this plan"}. Nothing is added until you confirm.</p>}
          <div className="mt-3 h-1 w-14 rounded-full bg-[#64b66a]" aria-hidden="true" />
          <form noValidate onSubmit={addSemester} className="mt-5 flex flex-wrap items-end gap-4">
            <label className="min-w-[140px] flex-1 text-sm font-semibold text-[#516f62] sm:max-w-[240px]">
              Term
              <select value={term} onChange={(event) => { setTerm(event.target.value as Term); setError(""); }} className={`${inputClass} mt-1`}>
                {terms.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="min-w-[120px] flex-1 text-sm font-semibold text-[#516f62] sm:max-w-[160px]">
              Year
              <input value={year} onChange={(event) => { setYear(event.target.value); setError(""); }} inputMode="numeric" pattern="[0-9]{4}" placeholder="YYYY" required className={`${inputClass} mt-1`} />
            </label>
            <button type="submit" disabled={semesters.length >= MAX_SEMESTERS} className={`${primaryButton} disabled:cursor-not-allowed disabled:opacity-40`}>+ Add Semester</button>
          </form>
          {semesters.length >= MAX_SEMESTERS && <p className="mt-3 text-sm text-[#79663f]">A course plan can contain up to {MAX_SEMESTERS} semesters. Remove a semester to add another.</p>}
          {error && (
            <div role="alert" className="mt-3">
              <button type="button" onClick={() => setError("")} aria-label={`Dismiss message: ${error}`} className="inline-flex max-w-full items-center gap-2 rounded-md pr-2 text-left text-sm text-[#a33d3d] transition hover:bg-[#fff0f0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center">
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4">
                    <path d="m6 6 12 12M18 6 6 18" />
                  </svg>
                </span>
                <span>{error}</span>
              </button>
            </div>
          )}
        </section>

        <div className="mt-8 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl font-extrabold tracking-tight">Your Plan</h2>
          <div className="flex items-center gap-3 text-sm text-[#516f62]">
            {saveStatus === "error" ? (
              <>
                <p role="alert">{saveError}</p>
                <button type="button" onClick={() => {
                  saveRetriesRef.current = { snapshot: JSON.stringify(latestPlanRef.current), count: 0 };
                  setSaveAttempt((attempt) => attempt + 1);
                }} className="font-bold text-[#236a3c] underline">Retry</button>
              </>
            ) : saveStatus === "saving" || planHasUnsavedChanges ? (
              <p role="status">Saving...</p>
            ) : (
              <p role="status">All changes saved</p>
            )}
          </div>
        </div>
        {planEditError && <div role="alert" className="mt-4 flex items-center gap-2 rounded-lg border border-[#e5c4c4] bg-white p-4 text-sm text-[#a33d3d]"><DismissNotification onDismiss={() => setPlanEditError("")} label="Dismiss plan validation message" /><span>{planEditError}</span></div>}
        {undo && (
          <div className="mt-4 flex items-center justify-between gap-4 rounded-lg border border-[#dce9df] bg-white p-4 text-sm">
            <div className="flex min-w-0 items-center gap-2">
              <DismissNotification onDismiss={() => setUndo(null)} label="Dismiss removal notification and undo option" />
              <span role="status">{undo.label}</span>
            </div>
            <button type="button" onClick={() => {
              const validationError = applyPlan(undo.plan);
              if (validationError) setPlanEditError(validationError);
              else setUndo(null);
            }} className="font-bold text-[#236a3c] underline">Undo</button>
          </div>
        )}
        {semesters.length === 0 ? (
          <div className="mt-4 rounded-[24px] border border-dashed border-[#b7cdbd] bg-[#f9fcf9] px-6 py-12 text-center">
            <p className="text-lg font-bold">No semesters planned yet</p>
            <p className="mt-2 text-sm text-[#516f62]">Add a semester to start building your course plan.</p>
          </div>
        ) : (
          <div className="mt-4 grid items-start gap-6 lg:grid-cols-2">
            {semesters.map((semester) => {
              const key = semesterKey(semester);
              return (
                <SemesterCard
                  key={key}
                  semester={semester}
                  initialCourse={key === targetKey ? target?.course : undefined}
                  history={history}
                  onAddCourse={(course, replaceScheduled) => addCourse(key, course, replaceScheduled)}
                  onChangeColor={(code, colorIndex) => changeCourseColor(key, code, colorIndex)}
                  onRemoveCourse={(code) => {
                    const course = semester.courses.find((item) => item.code === code);
                    if (course) setPendingRemoval({ kind: "course", semesterKey: key, semesterLabel: `${semester.term} ${semester.year}`, code: course.code });
                  }}
                  onRemoveSemester={() => setPendingRemoval({ kind: "semester", semesterKey: key, semesterLabel: `${semester.term} ${semester.year}`, courseCount: semester.courses.length })}
                />
              );
            })}
          </div>
        )}
      </div>
      {pendingRemoval && <RemovalDialog request={pendingRemoval} onCancel={() => setPendingRemoval(null)} onConfirm={confirmRemoval} />}
    </main>
  );
}
