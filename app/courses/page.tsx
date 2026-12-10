
"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import CachedCourseNotice from "@/components/CachedCourseNotice";
import { cachedAtFromHeaders } from "@/lib/courseSnapshot";
import useCourses from "@/components/useCourses";
import useEligibilityHistory from "@/components/useEligibilityHistory";
import CourseEligibility from "@/components/CourseEligibility";
import EligibilityIndicator from "@/components/EligibilityIndicator";
import InstructorRatings from "@/components/InstructorRatings";
import EligibilityExplanation from "@/components/EligibilityExplanation";
import {
  evaluateCourseEligibility,
  type EligibilityResult,
} from "@/lib/eligibilityService";
import { courseHref } from "@/lib/courseInfo";
import {
  formatCredits,
  formatSeatsOpen,
  groupSections,
  matchesSearch,
  type CourseGroup,
} from "@/lib/courseSearch";

type Section = ReturnType<typeof useCourses>["courses"][number];

interface SemesterOption {
  label: string;
  code: string;
}

const SEMESTERS: SemesterOption[] = [
  { label: "Spring 2027", code: "202730" },
  { label: "Spring Extension 2027", code: "202733" },
  { label: "Fall 2026", code: "202710" },
  { label: "Fall Extension 2026", code: "202713" },
  { label: "Summer 2026", code: "202640" },
  { label: "Summer Extension 2026", code: "202643" },
  { label: "Spring 2026", code: "202630" },
  { label: "Spring Extension 2026", code: "202633" },
];

const CAMPUSES = [
  { code: "HAW", name: "Hawaii Community College" },
  { code: "HON", name: "Honolulu Community College" },
  { code: "KAP", name: "Kapiolani Community College" },
  { code: "KAU", name: "Kauai Community College" },
  { code: "LEE", name: "Leeward Community College" },
  { code: "HIL", name: "University of Hawaii at Hilo" },
  { code: "MAN", name: "University of Hawaii at Manoa" },
  { code: "MAU", name: "University of Hawaii Maui College" },
  { code: "WOA", name: "University of Hawaii - West Oahu" },
  { code: "WIN", name: "Windward Community College" },
] as const;

const DEFAULT_SUBJECT = "ICS";
const DEFAULT_TERM_CODE = "202730";
const DEFAULT_CAMPUS = "MAN";

export default function CoursesPage() {
  const historyState = useEligibilityHistory();

  const [selectedTermCode, setSelectedTermCode] =
    useState(DEFAULT_TERM_CODE);
  const [selectedCampus, setSelectedCampus] =
    useState(DEFAULT_CAMPUS);

  const selectedSemester =
    SEMESTERS.find(
      (semester) => semester.code === selectedTermCode
    ) ?? SEMESTERS[0];

  const selectedCampusName =
    CAMPUSES.find(
      (campus) => campus.code === selectedCampus
    )?.name ?? selectedCampus;

  const [selectedSubject, setSelectedSubject] =
    useState(DEFAULT_SUBJECT);
  const [subjectCodes, setSubjectCodes] = useState<string[]>([]);
  const [subjectSearch, setSubjectSearch] = useState("");
  const [subjectDropdownOpen, setSubjectDropdownOpen] =
    useState(false);
  const [subjectsLoading, setSubjectsLoading] = useState(true);
  const [subjectsError, setSubjectsError] = useState(false);

  const [subjectsCachedAt, setSubjectsCachedAt] = useState<string | null>(null);

  const { courses, loading, error, cachedAt } = useCourses(
    selectedSubject,
    selectedTermCode,
    selectedCampus
  );

  const [query, setQuery] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchSubjects() {
      setSubjectsLoading(true);
      setSubjectsError(false);
      setSubjectsCachedAt(null);

      try {
        const params = new URLSearchParams({
          termCode: selectedTermCode,
          campusCode: selectedCampus,
        });

        const response = await fetch(
          `/api/subjects?${params.toString()}`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error(
            `Failed to fetch subjects: ${response.status}`
          );
        }

        const data: unknown = await response.json();

        if (
          !Array.isArray(data) ||
          !data.every((subject) => typeof subject === "string")
        ) {
          throw new Error("Unexpected subject list format");
        }

        const subjects = data as string[];

        if (controller.signal.aborted) return;
        setSubjectCodes(subjects);
        setSubjectsCachedAt(cachedAtFromHeaders(response.headers));
      } catch (error) {
        if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
          return;
        }

        console.error("Error loading subjects:", error);
        setSubjectsError(true);
        setSubjectCodes([]);
      } finally {
        if (!controller.signal.aborted) {
          setSubjectsLoading(false);
        }
      }
    }

    fetchSubjects();

    return () => controller.abort();
  }, [selectedTermCode, selectedCampus]);

  const filteredSubjects = useMemo(() => {
    return subjectCodes.filter((subject) =>
      subject
        .toLowerCase()
        .includes(subjectSearch.trim().toLowerCase())
    );
  }, [subjectCodes, subjectSearch]);

  const allCourses = useMemo(
    () => groupSections(courses),
    [courses]
  );

  const eligibilityByCourse = useMemo(() => {
    if (historyState.status !== "signed_in") {
      return new Map<string, EligibilityResult>();
    }

    const history = historyState.history;
    if (process.env.NODE_ENV === "development") {
      allCourses
        .filter(
          (course) =>
            course.subject === "MATH" &&
            course.courseNumber === "252A"
        )
    }

    return new Map(
      allCourses.map((course) => [
        course.key,
        evaluateCourseEligibility(
          {
            subject: course.subject,
            courseNumber: course.courseNumber,
            description: course.sections.find(
              (section) => section.description?.trim()
            )?.description,
          },
          history,
        ),
      ])
    );
  }, [allCourses, historyState]);

  const results = useMemo(
    () => allCourses.filter((course) => matchesSearch(course, query)),
    [allCourses, query]
  );

  function handleSemesterChange(termCode: string) {
    setSelectedTermCode(termCode);
    setSubjectDropdownOpen(false);
    setSubjectSearch("");
    setQuery("");
    setOpenKey(null);
  }

  function handleCampusChange(campusCode: string) {
    setSelectedCampus(campusCode);
    setSubjectDropdownOpen(false);
    setSubjectSearch("");
    setQuery("");
    setOpenKey(null);
  }

  return (
    <main className="w-full flex-1 bg-[#f0f6f1] px-5 py-10 text-[#16362e] sm:px-8 lg:px-12 lg:py-14">
      <div className="mx-auto w-full max-w-5xl">
        <header>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#102e25] sm:text-4xl">
            Browse Courses
          </h1>

          <p className="mt-2 text-base text-[#557166] sm:text-lg">
            Search {selectedSubject} courses offered at{" "}
            {selectedCampusName} in {selectedSemester.label}.
          </p>
          <CourseEligibility state={historyState} />
        </header>

        <div className="mt-8">
          <label htmlFor="course-search" className="sr-only">
            Search by course code or name
          </label>

          <div className="relative">
            <Image
              src="/images/features/search.png"
              alt=""
              width={22}
              height={22}
              className="pointer-events-none absolute left-4 top-1/2 h-[22px] w-[22px] -translate-y-1/2 opacity-55"
            />

            <input
              id="course-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by course code or name"
              autoComplete="off"
              className="block h-14 w-full rounded-xl border border-[#bfcec5] bg-white py-3 pl-12 pr-4 text-base text-[#17382e] shadow-sm outline-none transition-colors placeholder:text-[#82968c] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setSubjectDropdownOpen((open) => !open);
                  setSubjectSearch("");
                }}
                aria-expanded={subjectDropdownOpen}
                aria-haspopup="listbox"
                className="flex items-center gap-2 rounded-full border border-[#cfddd4] bg-white px-4 py-2 font-semibold text-[#2c5246] transition-colors hover:bg-[#f7fbf8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#278447]"
              >
                Department: {selectedSubject}

                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  className={`h-4 w-4 fill-current transition-transform ${
                    subjectDropdownOpen ? "rotate-180" : ""
                  }`}
                >
                  <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
                </svg>
              </button>

              {subjectDropdownOpen && (
                <>
                  <button
                    type="button"
                    aria-label="Close department dropdown"
                    className="fixed inset-0 z-10 cursor-default"
                    onClick={() => setSubjectDropdownOpen(false)}
                  />

                  <div className="absolute left-0 top-full z-20 mt-2 w-64 overflow-hidden rounded-xl border border-[#cfddd4] bg-white shadow-lg">
                    <div className="border-b border-[#e4ece7] p-2">
                      <label
                        htmlFor="subject-search"
                        className="sr-only"
                      >
                        Search subject codes
                      </label>

                      <input
                        id="subject-search"
                        type="search"
                        value={subjectSearch}
                        onChange={(event) =>
                          setSubjectSearch(event.target.value)
                        }
                        placeholder="Search subjects..."
                        autoComplete="off"
                        autoFocus
                        className="w-full rounded-lg border border-[#dbe6df] px-3 py-2.5 text-sm text-[#17382e] outline-none placeholder:text-[#82968c] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
                      />
                    </div>

                    <div
                      role="listbox"
                      aria-label="Available departments"
                      className="max-h-60 overflow-y-auto p-1"
                    >
                      {subjectsLoading ? (
                        <p className="px-3 py-4 text-center text-sm text-[#82968c]">
                          Loading subjects...
                        </p>
                      ) : subjectsError ? (
                        <p className="px-3 py-4 text-center text-sm text-[#8a3b2e]">
                          Could not load subjects.
                        </p>
                      ) : filteredSubjects.length > 0 ? (
                        filteredSubjects.map((subject) => (
                          <button
                            key={subject}
                            type="button"
                            role="option"
                            aria-selected={selectedSubject === subject}
                            onClick={() => {
                              setSelectedSubject(subject);
                              setSubjectDropdownOpen(false);
                              setSubjectSearch("");
                              setOpenKey(null);
                              setQuery("");
                            }}
                            className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-[#f0f6f1] ${
                              selectedSubject === subject
                                ? "bg-[#e3f6df] font-bold text-[#1f6b37]"
                                : "text-[#2c5246]"
                            }`}
                          >
                            {subject}

                            {selectedSubject === subject && (
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 20 20"
                                className="h-4 w-4 fill-current"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L8 12.6l7.3-7.3a1 1 0 0 1 1.4 0Z"
                                  clipRule="evenodd"
                                />
                              </svg>
                            )}
                          </button>
                        ))
                      ) : (
                        <p className="px-3 py-4 text-center text-sm text-[#82968c]">
                          No subjects found.
                        </p>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <label htmlFor="campus-select" className="sr-only">
              Select campus
            </label>

            <select
              id="campus-select"
              value={selectedCampus}
              onChange={(event) =>
                handleCampusChange(event.target.value)
              }
              className="max-w-full cursor-pointer rounded-full border border-[#cfddd4] bg-white px-3 py-2 font-semibold text-[#2c5246] outline-none transition-colors hover:bg-[#f7fbf8] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
            >
              {CAMPUSES.map((campus) => (
                <option key={campus.code} value={campus.code}>
                  {campus.name}
                </option>
              ))}
            </select>

            <label htmlFor="semester-select" className="sr-only">
              Select semester
            </label>

            <select
              id="semester-select"
              value={selectedTermCode}
              onChange={(event) =>
                handleSemesterChange(event.target.value)
              }
              className="max-w-full cursor-pointer rounded-full border border-[#cfddd4] bg-white px-3 py-2 font-semibold text-[#2c5246] outline-none transition-colors hover:bg-[#f7fbf8] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
            >
              {SEMESTERS.map((semester) => (
                <option
                  key={semester.code}
                  value={semester.code}
                >
                  {semester.label}
                </option>
              ))}
            </select>

            {!loading && !error && (
              <span className="ml-auto text-[#557166]" aria-live="polite">
                {results.length} of {allCourses.length} courses
              </span>
            )}
          </div>
        </div>

        <section aria-label="Search results" className="mt-6">
          {!subjectsLoading && subjectsCachedAt && <CachedCourseNotice cachedAt={subjectsCachedAt} subjectList className="mb-4" />}

          {loading && <StatusMessage>Loading courses…</StatusMessage>}

          {!loading && error && (
            <StatusMessage tone="error">
              We couldn&apos;t load courses right now. Please try again in a
              moment.
            </StatusMessage>
          )}

          {!loading && !error && cachedAt && <CachedCourseNotice cachedAt={cachedAt} className="mb-4" />}
          {!loading && !error && !cachedAt && allCourses.some((course) => course.seatsOpen === null) && (
            <p role="status" className="mb-4 rounded-xl border border-[#e5d8ae] bg-[#fff8e6] px-4 py-3 text-sm text-[#805500]">
              Live seat availability is unavailable for some sections. Other course information is still available.
            </p>
          )}

          {!loading && !error && results.length === 0 && (
            <StatusMessage>
              {allCourses.length === 0
                ? `No ${selectedSubject} classes are listed at ${selectedCampusName} for ${selectedSemester.label}.`
                : `No courses match "${query.trim()}".`}
            </StatusMessage>
          )}

          {!loading && !error && results.length > 0 && (
            <ul className="space-y-3">
              {results.map((course) => (
                <CourseRow
                  key={course.key}
                  course={course}
                  eligibility={eligibilityByCourse.get(course.key)}
                  open={openKey === course.key}
                  onToggle={() =>
                    setOpenKey((current) =>
                      current === course.key ? null : course.key
                    )
                  }
                  termCode={selectedTermCode}
                  campusCode={selectedCampus}
                  semesterLabel={selectedSemester.label}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

function CourseRow({
  course,
  open,
  onToggle,
  eligibility,
  termCode,
  campusCode,
  semesterLabel,
}: {
  course: CourseGroup<Section>;
  open: boolean;
  onToggle: () => void;
  eligibility?: EligibilityResult;
  termCode: string;
  campusCode: string;
  semesterLabel: string;
}) {
  const panelId = `sections-${course.key}`;
  const sectionCount = course.sections.length;

  const detailsHref = `${courseHref(
    course.subject,
    course.courseNumber
  )}?termCode=${termCode}&campusCode=${campusCode}&semester=${encodeURIComponent(
    semesterLabel
  )}`;

  return (
    <li className="overflow-hidden rounded-2xl border border-[#dbe6df] bg-white shadow-[0_6px_20px_rgba(24,63,46,0.06)]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 text-left transition-colors hover:bg-[#f7fbf8] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#278447] sm:px-6"
      >
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <p className="text-lg font-extrabold text-[#102e25] sm:text-xl">
            {course.subject} {course.courseNumber}
          </p>

          <p className="truncate text-sm font-medium text-[#3d5f53] sm:text-base">
            {course.title}
          </p>
        </div>

        <div className="flex w-full items-center gap-4 text-sm text-[#557166] sm:w-auto">
          {eligibility && <EligibilityIndicator result={eligibility} />}
          <span>{formatCredits(course.credits)}</span>

          <span>
            {sectionCount} {sectionCount === 1 ? "section" : "sections"}
          </span>

          <span
            className={`rounded-full px-3 py-1 font-semibold ${
              course.seatsOpen === null
                ? "bg-[#f2eee3] text-[#805500]"
                : course.seatsOpen > 0
                ? "bg-[#e3f6df] text-[#1f6b37]"
                : "bg-[#f3e9e7] text-[#8a3b2e]"
            }`}
          >
            {formatSeatsOpen(course.seatsOpen)}
          </span>

          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className={`ml-auto h-5 w-5 shrink-0 fill-current transition-transform sm:ml-0 ${
              open ? "rotate-180" : ""
            }`}
          >
            <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
          </svg>
        </div>
      </button>

      {open && (
        <div
          id={panelId}
          className="border-t border-[#e4ece7] bg-[#fbfdfb] px-5 py-4 sm:px-6"
        >
          {eligibility && eligibility.status !== "unchecked" && eligibility.messages.length > 0 && (
            <div className="mb-4 rounded-xl border border-[#dbe6df] bg-white px-4 py-3">
              <p className="text-sm font-bold text-[#102e25]">Your eligibility</p>
              <EligibilityIndicator result={eligibility} />
              <EligibilityExplanation result={eligibility} />
            </div>
          )}
          <SectionTable sections={course.sections} campusCode={campusCode} />

          <Link
            href={detailsHref}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#123f35] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0b3029] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#278447]"
          >
            View course details <span aria-hidden="true">→</span>
          </Link>
        </div>
      )}
    </li>
  );
}

function SectionTable({ sections, campusCode }: { sections: Section[]; campusCode: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-[#6b8479]">
          <tr>
            <th className="py-2 pr-4 font-semibold">CRN</th>
            <th className="py-2 pr-4 font-semibold">Section</th>
            <th className="py-2 pr-4 font-semibold">Instructor</th>
            <th className="py-2 pr-4 font-semibold">Days &amp; time</th>
            <th className="py-2 font-semibold">Seats</th>
          </tr>
        </thead>

        <tbody className="divide-y divide-[#e4ece7] text-[#21443a]">
          {sections.map((section) => (
            <tr key={section.crn || section.section}>
              <td className="py-2 pr-4 font-mono">{section.crn}</td>
              <td className="py-2 pr-4">{section.section}</td>
              <td className="py-2 pr-4">
                {section.instructors.length > 0
                  ? <InstructorRatings names={section.instructors.map((person) => `${person.firstName} ${person.lastName}`.trim())} campusCode={campusCode} />
                  : "TBA"}
              </td>
              <td className="py-2 pr-4">{formatMeetings(section)}</td>
              <td className="py-2">
                {section.seatsAvailable ?? "Unknown"}
                {section.maximumEnrollment !== null &&
                  ` / ${section.maximumEnrollment}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatusMessage({
  children,
  tone = "info",
}: {
  children: React.ReactNode;
  tone?: "info" | "error";
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-2xl border px-6 py-10 text-center text-base ${
        tone === "error"
          ? "border-[#ecd2cc] bg-[#fdf5f3] text-[#8a3b2e]"
          : "border-[#dbe6df] bg-white text-[#557166]"
      }`}
    >
      {children}
    </p>
  );
}

function formatMeetings(section: Section): string {
  const meetings = section.meetings.filter(
    (meeting) => meeting.days || meeting.startTime
  );

  if (meetings.length === 0) return "TBA";

  return meetings
    .map((meeting) =>
      [
        meeting.days,
        meeting.startTime && `${meeting.startTime}-${meeting.endTime}`,
      ]
        .filter(Boolean)
        .join(" ")
    )
    .join("; ");
}
