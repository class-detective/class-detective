"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, use, useEffect, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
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
  COURSE_BROWSE_CAMPUSES as CAMPUSES,
  COURSE_BROWSE_SEMESTERS as SEMESTERS,
  courseCampusName,
  courseBrowseHref,
  initialCourseBrowseState,
  saveCourseBrowseState,
} from "@/lib/courseBrowseState";
import {
  formatCredits,
  formatSeatsOpen,
  groupSections,
  matchesSearch,
  type CourseGroup,
} from "@/lib/courseSearch";

type Section = ReturnType<typeof useCourses>["courses"][number];

export default function CoursesPage() {
  return (
    <Suspense fallback={<CoursesFallback />}>
      <CourseBrowser />
    </Suspense>
  );
}

// Shown in the prerendered HTML until the browser restores the last search.
function CoursesFallback() {
  return (
    <main className="w-full flex-1 bg-[#f0f6f1] px-5 py-10 text-[#16362e] sm:px-8 lg:px-12 lg:py-14">
      <div className="mx-auto w-full max-w-5xl">
        <h1 className="text-3xl font-extrabold tracking-tight text-[#102e25] sm:text-4xl">
          Browse Courses
        </h1>
        <p role="status" className="mt-2 text-base text-[#557166] sm:text-lg">
          Loading courses…
        </p>
      </div>
    </main>
  );
}

function CourseBrowser() {
  // The last search lives in the URL and this tab's sessionStorage, which only
  // exist in the browser, so this part of the page is not prerendered.
  use(browser("Course Browse restores your last search from the URL and this tab's session."));
  const [initial] = useState(() => initialCourseBrowseState(window.location.search));
  const historyState = useEligibilityHistory();

  const [selectedTermCode, setSelectedTermCode] =
    useState(initial.termCode);
  const [selectedCampus, setSelectedCampus] =
    useState(initial.campusCode);

  const selectedSemester =
    SEMESTERS.find(
      (semester) => semester.code === selectedTermCode
    ) ?? SEMESTERS[0];

  const selectedCampusName = courseCampusName(selectedCampus);

  const [selectedSubject, setSelectedSubject] =
    useState(initial.subject);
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

  const [query, setQuery] = useState(initial.query);
  const [openKey, setOpenKey] = useState<string | null>(initial.openKey);
  const [selectedDays, setSelectedDays] = useState<string[]>(initial.days);
  const [meetingStartTime, setMeetingStartTime] = useState(initial.startTime);
  const [meetingEndTime, setMeetingEndTime] = useState(initial.endTime);
  const [selectedInstructor, setSelectedInstructor] = useState(initial.instructor);
  const [instructorSearch, setInstructorSearch] = useState("");
  const [instructorDropdownOpen, setInstructorDropdownOpen] =
    useState(false);
  const [selectedLevel, setSelectedLevel] = useState(initial.level);
  const [selectedCredits, setSelectedCredits] = useState(initial.credits);
  // Reopen the filter panel when coming back with filters applied.
  const [filtersOpen, setFiltersOpen] = useState(
    () =>
      initial.days.length > 0 ||
      Boolean(initial.startTime || initial.endTime || initial.instructor || initial.level || initial.credits)
  );
  // Bring the course that was open back into view once its row is listed again.
  const scrollToKey = useRef(initial.openKey);

  // Keep the URL and this tab's saved state in step with what is on screen, so
  // the browser's back button, a reload, the navbar link and "Back to search"
  // all return to the same results.
  useEffect(() => {
    const state = {
      termCode: selectedTermCode,
      campusCode: selectedCampus,
      subject: selectedSubject,
      query,
      days: selectedDays,
      startTime: meetingStartTime,
      endTime: meetingEndTime,
      instructor: selectedInstructor,
      level: selectedLevel,
      credits: selectedCredits,
      openKey,
    };
    saveCourseBrowseState(state);
    const href = courseBrowseHref(state);
    if (
      window.location.pathname === "/courses" &&
      `${window.location.pathname}${window.location.search}` !== href
    ) {
      window.history.replaceState(null, "", href);
    }
  }, [
    selectedTermCode,
    selectedCampus,
    selectedSubject,
    query,
    selectedDays,
    meetingStartTime,
    meetingEndTime,
    selectedInstructor,
    selectedLevel,
    selectedCredits,
    openKey,
  ]);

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
  const manualSubject = subjectSearch.trim().toUpperCase();
  const canSearchSubject = /^[A-Z]{2,5}$/.test(manualSubject) && !subjectCodes.includes(manualSubject) && filteredSubjects.length === 0;

  function selectSubject(subject: string) {
    setSelectedSubject(subject);
    setSubjectDropdownOpen(false);
    setSubjectSearch("");
    setOpenKey(null);
    setQuery("");
    setSelectedInstructor("");
    setInstructorSearch("");
  }

  const allCourses = useMemo(
    () => groupSections(courses),
    [courses]
  );

  const instructorOptions = useMemo(() => {
    const names = courses.flatMap((section) =>
      section.instructors
        .map((person) =>
          `${person.firstName} ${person.lastName}`.trim()
        )
        .filter(Boolean)
    );

    return [...new Set(names)].sort((a, b) =>
      a.localeCompare(b)
    );
  }, [courses]);

  const levelOptions = useMemo(() => {
    const levels = allCourses
      .map((course) => getCourseLevel(course.courseNumber))
      .filter((level): level is number => level !== null)
      .map((level) => (level >= 500 ? 500 : level));

    return [...new Set(levels)].sort((a, b) => a - b);
  }, [allCourses]);

  const creditOptions = useMemo(() => {
    const credits = allCourses
      .map((course) => getNumericCredits(course.credits))
      .filter((credit): credit is number => credit !== null);

    return [...new Set(credits)].sort((a, b) => a - b);
  }, [allCourses]);

  const filteredInstructors = useMemo(
    () =>
      instructorOptions.filter((name) =>
        name
          .toLowerCase()
          .includes(instructorSearch.trim().toLowerCase())
      ),
    [instructorOptions, instructorSearch]
  );

  const eligibilityByCourse = useMemo(() => {
    if (historyState.status !== "signed_in") {
      return new Map<string, EligibilityResult>();
    }

    const history = historyState.history;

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
          history
        ),
      ])
    );
  }, [allCourses, historyState]);

  const results = useMemo(
    () =>
      allCourses.filter((course) => {
        if (!matchesSearch(course, query)) return false;

        const courseLevel = getCourseLevel(course.courseNumber);

        if (selectedLevel) {
          const requestedLevel = Number(selectedLevel);

          if (courseLevel === null) return false;

          if (
            requestedLevel === 500
              ? courseLevel < 500
              : courseLevel !== requestedLevel
          ) {
            return false;
          }
        }

        if (selectedCredits) {
          const credits = getNumericCredits(course.credits);

          if (
            credits === null ||
            credits !== Number(selectedCredits)
          ) {
            return false;
          }
        }

        return course.sections.some((section) => {
          const instructorMatches =
            !selectedInstructor ||
            section.instructors.some(
              (person) =>
                `${person.firstName} ${person.lastName}`.trim() ===
                selectedInstructor
            );

          return (
            instructorMatches &&
            sectionMatchesMeetingFilters(
              section,
              selectedDays,
              meetingStartTime,
              meetingEndTime
            )
          );
        });
      }),
    [
      allCourses,
      query,
      selectedDays,
      meetingStartTime,
      meetingEndTime,
      selectedInstructor,
      selectedLevel,
      selectedCredits,
    ]
  );

  useEffect(() => {
    const key = scrollToKey.current;
    if (!key || loading) return;
    scrollToKey.current = null;
    if (results.some((course) => course.key === key)) {
      document
        .getElementById(`course-${key}`)
        ?.scrollIntoView({ block: "center" });
    }
  }, [results, loading]);

  const activeFilterCount =
    selectedDays.length +
    Number(Boolean(meetingStartTime || meetingEndTime)) +
    Number(Boolean(selectedInstructor)) +
    Number(Boolean(selectedLevel)) +
    Number(Boolean(selectedCredits));

  function clearFilters() {
    setSelectedDays([]);
    setMeetingStartTime("");
    setMeetingEndTime("");
    setSelectedInstructor("");
    setInstructorSearch("");
    setSelectedLevel("");
    setSelectedCredits("");
  }

  function handleSemesterChange(termCode: string) {
    setSelectedTermCode(termCode);
    setSubjectDropdownOpen(false);
    setSubjectSearch("");
    setQuery("");
    setSelectedInstructor("");
    setInstructorSearch("");
    setInstructorDropdownOpen(false);
    setOpenKey(null);
  }

  function handleCampusChange(campusCode: string) {
    setSelectedCampus(campusCode);
    setSubjectDropdownOpen(false);
    setSubjectSearch("");
    setQuery("");
    setSelectedInstructor("");
    setInstructorSearch("");
    setInstructorDropdownOpen(false);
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

          <div className="mt-4 rounded-xl border border-[#cfddd4] bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setFiltersOpen((open) => !open)}
                aria-expanded={filtersOpen}
                className="flex min-h-10 items-center gap-2 font-semibold text-[#2c5246] hover:text-[#1f6b37]"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  className="h-5 w-5 fill-current"
                >
                  <path d="M3 4a1 1 0 0 1 1-1h12a1 1 0 0 1 .8 1.6L12 10.5V16a1 1 0 0 1-1.45.9l-2-1A1 1 0 0 1 8 15v-4.5L3.2 4.6A1 1 0 0 1 3 4Z" />
                </svg>

                Filters

                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-[#e3f6df] px-2 py-0.5 text-xs font-bold text-[#1f6b37]">
                    {activeFilterCount} active
                  </span>
                )}

                <span className="text-xs">
                  {filtersOpen ? "▲" : "▼"}
                </span>
              </button>

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-sm font-semibold text-[#557166] underline underline-offset-2 hover:text-[#1f6b37]"
                >
                  Clear filters
                </button>
              )}
            </div>

            {filtersOpen && (
              <div className="mt-4 grid gap-4 border-t border-[#e4ece7] pt-4 sm:grid-cols-2 lg:grid-cols-3">
                <fieldset>
                  <legend className="mb-2 text-sm font-bold text-[#2c5246]">
                    Meeting day
                  </legend>

                  <div className="flex flex-wrap gap-2">
                    {[
                      ["M", "Mon"],
                      ["T", "Tue"],
                      ["W", "Wed"],
                      ["R", "Thu"],
                      ["F", "Fri"],
                      ["S", "Sat"],
                    ].map(([value, label]) => {
                      const selected = selectedDays.includes(value);

                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setSelectedDays((current) =>
                              selected
                                ? current.filter((day) => day !== value)
                                : [...current, value]
                            )
                          }
                          className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                            selected
                              ? "border-[#278447] bg-[#e3f6df] text-[#1f6b37]"
                              : "border-[#dbe6df] bg-white text-[#557166] hover:bg-[#f7fbf8]"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <p className="mt-1 text-xs text-[#82968c]">
                    Selecting multiple days requires the class to meet on
                    all selected days.
                  </p>
                </fieldset>

                <fieldset>
                  <legend className="mb-2 text-sm font-bold text-[#2c5246]">
                    Meeting time
                  </legend>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-[#557166]">
                      Starts around
                      <input
                        type="time"
                        value={meetingStartTime}
                        onChange={(event) =>
                          setMeetingStartTime(event.target.value)
                        }
                        className="mt-1 w-full rounded-lg border border-[#dbe6df] bg-white px-2 py-2 text-sm text-[#17382e] outline-none focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
                      />
                    </label>

                    <label className="text-xs text-[#557166]">
                      Ends around
                      <input
                        type="time"
                        value={meetingEndTime}
                        onChange={(event) =>
                          setMeetingEndTime(event.target.value)
                        }
                        className="mt-1 w-full rounded-lg border border-[#dbe6df] bg-white px-2 py-2 text-sm text-[#17382e] outline-none focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
                      />
                    </label>
                  </div>

                  <p className="mt-1 text-xs text-[#82968c]">
                    Shows meetings that overlap this time window.
                  </p>
                </fieldset>

                <div className="relative min-w-0 self-start">
                  <label
                    className="mb-2 block text-sm font-bold text-[#2c5246]"
                    htmlFor="instructor-filter-trigger"
                  >
                    Instructor
                  </label>

                  <button
                    id="instructor-filter-trigger"
                    type="button"
                    onClick={() => {
                      setInstructorDropdownOpen((open) => !open);
                      setInstructorSearch("");
                    }}
                    aria-expanded={instructorDropdownOpen}
                    aria-haspopup="listbox"
                    className="flex w-full items-center justify-between rounded-lg border border-[#dbe6df] bg-white px-3 py-2.5 text-left text-sm text-[#2c5246] outline-none hover:bg-[#f7fbf8] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
                  >
                    <span
                      className={
                        selectedInstructor
                          ? "font-medium"
                          : "text-[#82968c]"
                      }
                    >
                      {selectedInstructor || "All instructors"}
                    </span>

                    <span aria-hidden="true">▾</span>
                  </button>

                  {instructorDropdownOpen && (
                    <>
                      <button
                        type="button"
                        aria-label="Close instructor dropdown"
                        className="fixed inset-0 z-10 cursor-default"
                        onClick={() =>
                          setInstructorDropdownOpen(false)
                        }
                      />

                      <div className="absolute left-0 top-full z-20 mt-2 w-full overflow-hidden rounded-xl border border-[#cfddd4] bg-white shadow-lg">
                        <div className="border-b border-[#e4ece7] p-2">
                          <label
                            htmlFor="instructor-filter-search"
                            className="sr-only"
                          >
                            Search instructors
                          </label>

                          <input
                            id="instructor-filter-search"
                            type="search"
                            value={instructorSearch}
                            onChange={(event) =>
                              setInstructorSearch(event.target.value)
                            }
                            placeholder="Search instructors..."
                            autoComplete="off"
                            autoFocus
                            className="w-full rounded-lg border border-[#dbe6df] px-3 py-2.5 text-sm text-[#17382e] outline-none placeholder:text-[#82968c] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
                          />
                        </div>

                        <div
                          role="listbox"
                          aria-label="Available instructors"
                          className="max-h-60 overflow-y-auto p-1"
                        >
                          <button
                            type="button"
                            role="option"
                            aria-selected={!selectedInstructor}
                            onClick={() => {
                              setSelectedInstructor("");
                              setInstructorDropdownOpen(false);
                              setInstructorSearch("");
                            }}
                            className="w-full rounded-lg px-3 py-2.5 text-left text-sm text-[#2c5246] hover:bg-[#f0f6f1]"
                          >
                            All instructors
                          </button>

                          {filteredInstructors.length > 0 ? (
                            filteredInstructors.map((name) => (
                              <button
                                key={name}
                                type="button"
                                role="option"
                                aria-selected={
                                  selectedInstructor === name
                                }
                                onClick={() => {
                                  setSelectedInstructor(name);
                                  setInstructorDropdownOpen(false);
                                  setInstructorSearch("");
                                }}
                                className={`w-full rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[#f0f6f1] ${
                                  selectedInstructor === name
                                    ? "bg-[#e3f6df] font-bold text-[#1f6b37]"
                                    : "text-[#2c5246]"
                                }`}
                              >
                                {name}
                              </button>
                            ))
                          ) : (
                            <p className="px-3 py-4 text-center text-sm text-[#82968c]">
                              No instructors found.
                            </p>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="course-level-filter"
                    className="mb-2 block text-sm font-bold text-[#2c5246]"
                  >
                    Course level
                  </label>

                  <select
                    id="course-level-filter"
                    value={selectedLevel}
                    onChange={(event) =>
                      setSelectedLevel(event.target.value)
                    }
                    className="w-full rounded-lg border border-[#dbe6df] bg-white px-3 py-2.5 text-sm text-[#2c5246] outline-none focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
                  >
                    <option value="">All levels</option>

                    {levelOptions.map((level) => (
                      <option
                        key={level}
                        value={level >= 500 ? 500 : level}
                      >
                        {level >= 500
                          ? "500+ level"
                          : `${level} level`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="course-credits-filter"
                    className="mb-2 block text-sm font-bold text-[#2c5246]"
                  >
                    Credits
                  </label>

                  <select
                    id="course-credits-filter"
                    value={selectedCredits}
                    onChange={(event) =>
                      setSelectedCredits(event.target.value)
                    }
                    className="w-full rounded-lg border border-[#dbe6df] bg-white px-3 py-2.5 text-sm text-[#2c5246] outline-none focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
                  >
                    <option value="">Any credits</option>

                    {creditOptions.map((credit) => (
                      <option key={credit} value={credit}>
                        {credit} {credit === 1 ? "credit" : "credits"}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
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
                      ) : canSearchSubject ? (
                        <button type="button" role="option" aria-selected={selectedSubject === manualSubject} onClick={() => selectSubject(manualSubject)} className="w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[#236a3c] hover:bg-[#f0f6f1]">Search for {manualSubject}</button>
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
                            onClick={() => selectSubject(subject)}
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
          {loading && <StatusMessage>Loading courses…</StatusMessage>}

          {!loading && error && (
            <StatusMessage tone="error">
              We couldn&apos;t load courses right now. Please try again in a
              moment.
            </StatusMessage>
          )}

          {!subjectsLoading && subjectsCachedAt && (
            <CachedCourseNotice
              cachedAt={subjectsCachedAt}
              subjectList
              className="mb-4"
            />
          )}

          {!loading && !error && cachedAt && (
            <CachedCourseNotice
              cachedAt={cachedAt}
              className="mb-4"
            />
          )}

          {!loading &&
            !error &&
            !cachedAt &&
            allCourses.some((course) => course.seatsOpen === null) && (
              <p
                role="status"
                className="mb-4 rounded-xl border border-[#e5d8ae] bg-[#fff8e6] px-4 py-3 text-sm text-[#805500]"
              >
                Live seat availability is unavailable for some sections.
                Other course information is still available.
              </p>
            )}

          {!loading && !error && results.length === 0 && (
            <StatusMessage>
              {allCourses.length === 0
                ? `No ${selectedSubject} classes are listed at ${selectedCampusName} for ${selectedSemester.label}.`
                : "No courses match your search and filters."}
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
    <li id={`course-${course.key}`} className="overflow-hidden rounded-2xl border border-[#dbe6df] bg-white shadow-[0_6px_20px_rgba(24,63,46,0.06)]">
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

        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 text-sm text-[#557166] sm:w-auto sm:flex-nowrap [&>span]:whitespace-nowrap">
          {eligibility && (
            <EligibilityIndicator result={eligibility} />
          )}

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
          {eligibility &&
            eligibility.status !== "unchecked" &&
            eligibility.messages.length > 0 && (
              <div className="mb-4 rounded-xl border border-[#dbe6df] bg-white px-4 py-3">
                <p className="text-sm font-bold text-[#102e25]">
                  Your eligibility
                </p>
                <EligibilityIndicator result={eligibility} />
                <EligibilityExplanation result={eligibility} />
              </div>
            )}

          <SectionTable
            sections={course.sections}
            campusCode={campusCode}
          />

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

function SectionTable({
  sections,
  campusCode,
}: {
  sections: Section[];
  campusCode: string;
}) {
  const instructorNames = (section: Section) =>
    section.instructors.map((person) =>
      `${person.firstName} ${person.lastName}`.trim()
    );
  const seats = (section: Section) =>
    `${section.seatsAvailable ?? "Unknown"}${
      section.maximumEnrollment !== null ? ` / ${section.maximumEnrollment}` : ""
    }`;

  return (
    <>
    {/* Phones: one card per section instead of a table that scrolls sideways. */}
    <ul aria-label="Sections" className="space-y-2 sm:hidden">
      {sections.map((section) => (
        <li
          key={section.crn || section.section}
          className="rounded-xl border border-[#e4ece7] bg-white px-4 py-3 text-sm text-[#21443a]"
        >
          <p className="font-bold text-[#102e25]">
            Section {section.section}
            <span className="ml-2 font-mono text-xs font-normal text-[#557166]">CRN {section.crn}</span>
          </p>
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#6b8479]">Instructor</dt>
            <dd className="min-w-0 break-words">
              {section.instructors.length > 0 ? (
                <InstructorRatings names={instructorNames(section)} campusCode={campusCode} />
              ) : (
                "TBA"
              )}
            </dd>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#6b8479]">When</dt>
            <dd className="min-w-0 break-words">{formatMeetings(section)}</dd>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#6b8479]">Seats</dt>
            <dd>{seats(section)}</dd>
          </dl>
        </li>
      ))}
    </ul>
    <div className="hidden overflow-x-auto sm:block">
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
                {section.instructors.length > 0 ? (
                  <InstructorRatings
                    names={instructorNames(section)}
                    campusCode={campusCode}
                  />
                ) : (
                  "TBA"
                )}
              </td>
              <td className="py-2 pr-4">{formatMeetings(section)}</td>
              <td className="py-2">{seats(section)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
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
        meeting.startTime &&
          `${meeting.startTime}-${meeting.endTime}`,
      ]
        .filter(Boolean)
        .join(" ")
    )
    .join("; ");
}

function getCourseLevel(courseNumber: string): number | null {
  const number = Number.parseInt(courseNumber, 10);

  if (!Number.isFinite(number) || number <= 0) return null;

  return Math.floor(number / 100) * 100;
}

function getNumericCredits(credits: unknown): number | null {
  const value = Number.parseFloat(String(credits));

  return Number.isFinite(value) ? value : null;
}

function parseMeetingTime(
  value: string | null | undefined
): number | null {
  if (!value) return null;

  const normalized = value.trim().toUpperCase().replace(/\./g, "");
  const match = normalized.match(
    /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/
  );

  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3];

  if (
    minutes > 59 ||
    hours > 24 ||
    (meridiem && hours > 12)
  ) {
    return null;
  }

  if (meridiem === "AM" && hours === 12) hours = 0;
  if (meridiem === "PM" && hours !== 12) hours += 12;
  if (hours === 24 && minutes !== 0) return null;

  return hours * 60 + minutes;
}

function sectionMatchesMeetingFilters(
  section: Section,
  selectedDays: string[],
  meetingStartTime: string,
  meetingEndTime: string
): boolean {
  const hasTimeFilter = Boolean(meetingStartTime || meetingEndTime);
  const hasMeetingFilter = selectedDays.length > 0 || hasTimeFilter;

  if (!hasMeetingFilter) return true;

  const requestedStart = meetingStartTime
    ? parseMeetingTime(meetingStartTime)
    : 0;
  const requestedEnd = meetingEndTime
    ? parseMeetingTime(meetingEndTime)
    : 1439;

  if (
    requestedStart === null ||
    requestedEnd === null ||
    requestedStart > requestedEnd
  ) {
    return false;
  }

  const meetings = section.meetings;

  const meetingMatchesTime = (meeting: Section["meetings"][number]) => {
    if (!hasTimeFilter) return true;

    const start = parseMeetingTime(meeting.startTime);
    const end = parseMeetingTime(meeting.endTime);

    return (
      start !== null &&
      end !== null &&
      start <= requestedEnd &&
      end >= requestedStart
    );
  };

  if (selectedDays.length === 0) {
    return meetings.some(meetingMatchesTime);
  }

  return selectedDays.every((day) =>
    meetings.some(
      (meeting) =>
        meetingHasDay(meeting.days, day) &&
        meetingMatchesTime(meeting)
    )
  );
}

function meetingHasDay(
  meetingDays: string | null | undefined,
  requestedDay: string
): boolean {
  if (!meetingDays) return false;

  const normalized = meetingDays
    .toUpperCase()
    .replace(/[^A-Z]/g, "");

  const expanded = normalized
    .replace(/TH/g, "R")
    .replace(/TU/g, "T");

  return expanded.includes(requestedDay);
}