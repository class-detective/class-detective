
"use client";

import Link from "next/link";
import { use, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import CachedCourseNotice from "@/components/CachedCourseNotice";
import InstructorRatings from "@/components/InstructorRatings";
import useCourses from "@/components/useCourses";
import useEligibilityHistory, { type EligibilityHistoryState } from "@/components/useEligibilityHistory";
import CourseEligibility from "@/components/CourseEligibility";
import EligibilityIndicator from "@/components/EligibilityIndicator";
import EligibilityExplanation from "@/components/EligibilityExplanation";
import CourseFriends from "@/components/CourseFriends";
import CourseRequirements from "@/components/CourseRequirements";
import { evaluateCourseEligibility } from "@/lib/eligibilityService";
import { courseHref, courseTermLabel, courseTermOptions, defaultCourseTerm, parseCourseKey, splitDescription } from "@/lib/courseInfo";
import { formatCredits, groupSections } from "@/lib/courseSearch";
import { plannerCourseHref } from "@/lib/plannerNavigation";
import { courseCampusName, rememberCourseBrowseContext } from "@/lib/courseBrowseState";

type Section = ReturnType<typeof useCourses>["courses"][number];

export default function CourseInfo({
  params,
}: {
  params: Promise<{ courseKey: string }>;
}) {
  const { courseKey } = use(params);
  const searchParams = useSearchParams();
  const router = useRouter();
  const wanted = parseCourseKey(courseKey);
  const termCode = searchParams.get("termCode") || defaultCourseTerm;
  const campusCode = searchParams.get("campusCode") || "MAN";
  const semesterLabel = courseTermLabel(termCode);
  const plannedTermCode = searchParams.get("plannedTermCode") || undefined;
  const termOptions = courseTermOptions(termCode);

  return (
    <main className="w-full flex-1 bg-[#f0f6f1] px-5 py-10 text-[#16362e] sm:px-8 lg:px-12 lg:py-14">
      <div className="mx-auto w-full max-w-5xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <Link
            href="/courses"
            // Course Browse restores this tab's last search. With none saved
            // (say, this page was opened from the planner), it starts on this
            // course's semester, campus and department.
            onClick={() => rememberCourseBrowseContext({ termCode, campusCode, subject: wanted?.subject ?? "" })}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#278447] hover:underline"
          >
            <span aria-hidden="true">←</span> Back to search
          </Link>
          {wanted && (
            <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#3d5f53]">
              View semester
              <select
                value={termCode}
                onChange={(event) => router.push(courseHref(wanted.subject, wanted.courseNumber, { termCode: event.target.value, campusCode, plannedTermCode }))}
                className="rounded-lg border border-[#cfddd4] bg-white px-3 py-2 text-sm text-[#102e25] focus:outline-2 focus:outline-[#278447]"
              >
                {!termOptions.includes(termCode) && <option value={termCode}>{semesterLabel}</option>}
                {termOptions.map((code) => <option key={code} value={code}>{courseTermLabel(code)}</option>)}
              </select>
            </label>
          )}
        </div>
        {wanted && plannedTermCode && plannedTermCode !== termCode && (
          <p role="status" className="mt-5 rounded-xl border border-[#e5d8ae] bg-[#fff8e6] px-4 py-3 text-sm text-[#805500]">
            Planned for {courseTermLabel(plannedTermCode)}. Showing {semesterLabel} as a reference. Prerequisites, credits and sections may differ in the planned semester.
          </p>
        )}
        {wanted ? (
          <CourseInfoContent key={`${courseKey}:${termCode}:${campusCode}`} courseKey={courseKey} subject={wanted.subject} termCode={termCode} campusCode={campusCode} semesterLabel={semesterLabel} plannedTermCode={plannedTermCode} />
        ) : <StatusMessage tone="error">Course not found. Check the course code or return to Course Browse.</StatusMessage>}
      </div>
    </main>
  );
}

function CourseInfoContent({ courseKey, subject, termCode, campusCode, semesterLabel, plannedTermCode }: { courseKey: string; subject: string; termCode: string; campusCode: string; semesterLabel: string; plannedTermCode?: string }) {
  const { courses, loading, error, cachedAt } = useCourses(
    subject,
    termCode,
    campusCode
  );

  const historyState = useEligibilityHistory();

  const course = useMemo(() => {
    const key = parseCourseKey(courseKey);
    if (!key) return null;

    return (
      groupSections(courses).find(
        (group) =>
          group.subject === key.subject &&
          group.courseNumber === key.courseNumber
      ) ?? null
    );
  }, [courses, courseKey]);

  const plannerHref = course && historyState.status === "signed_in" ? plannerCourseHref(`${course.subject} ${course.courseNumber}`, plannedTermCode ?? termCode, campusCode) : null;

  return (
    <>
      {loading && <StatusMessage>Loading course…</StatusMessage>}

      {!loading && error && (
        <StatusMessage tone="error">
          We couldn&apos;t load course information right now. Please try again in a moment.
        </StatusMessage>
      )}

      {!loading && !error && cachedAt && <CachedCourseNotice cachedAt={cachedAt} className="mt-5" />}

      {!loading && !error && !course && (
        <StatusMessage>
          {parseCourseKey(courseKey)?.subject} {parseCourseKey(courseKey)?.courseNumber} is not listed for {semesterLabel} at {courseCampusName(campusCode)}. Choose another semester above or <Link href="/courses" className="font-semibold text-[#278447] hover:underline">browse all courses</Link>.
        </StatusMessage>
      )}

      {!loading && !error && plannerHref && <div className="mt-4 flex justify-end"><Link href={plannerHref} className="rounded-lg bg-[#21833c] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#176c30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]">Open in Planner <span aria-hidden="true">→</span></Link></div>}
      {!loading && !error && course && (
        <CourseDetails
          course={course}
          historyState={historyState}
          semesterLabel={semesterLabel}
          cachedAt={cachedAt}
          termCode={termCode}
          campusCode={campusCode}
        />
      )}
    </>
  );
}

function CourseDetails({
  course,
  historyState,
  semesterLabel,
  cachedAt,
  termCode,
  campusCode,
}: {
  termCode: string;
  campusCode: string;
  historyState: EligibilityHistoryState;
  semesterLabel: string;
  cachedAt: string | null;
  course: ReturnType<typeof groupSections<Section>>[number];
}) {
  const description =
    course.sections.find((s) => s.description?.trim())?.description ?? "";

  const { summary } = splitDescription(description);

  const eligibility =
    historyState.status === "signed_in"
      ? evaluateCourseEligibility(
          { ...course, description },
          historyState.history
        )
      : undefined;

  const attributes = uniqueBy(
    course.sections.flatMap((section) => section.attributes),
    (attribute) => attribute.code
  );

  return (
    <>
      <header className="mt-5">
        <h1 className="text-3xl font-extrabold tracking-tight text-[#102e25] sm:text-4xl">
          {course.subject} {course.courseNumber}
          <span className="font-bold text-[#3d5f53]">
            {" "}· {course.title}
          </span>
        </h1>

        {attributes.length > 0 && (
          <ul
            className="mt-3 flex flex-wrap gap-2"
            aria-label="Course attributes"
          >
            {attributes.map((attribute) => (
              <li
                key={attribute.code}
                title={attribute.description}
                className="rounded-full border border-[#cfddd4] bg-white px-3 py-1 text-sm font-semibold text-[#2c5246]"
              >
                {attribute.description || attribute.code}
              </li>
            ))}
          </ul>
        )}

        <p className="mt-5 max-w-3xl text-base leading-relaxed text-[#2c4a40] sm:text-lg">
          {summary || "No description is listed for this course."}
        </p>
      </header>

      {!cachedAt && course.seatsOpen === null && (
        <p role="status" className="mt-5 rounded-xl border border-[#e5d8ae] bg-[#fff8e6] px-4 py-3 text-sm text-[#805500]">
          Live seat availability is unavailable for some sections. Other course information is still available.
        </p>
      )}

      <div className="mt-8 grid items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title="Course Information">
          <dl className="divide-y divide-[#e4ece7] text-sm sm:text-base">
            <InfoRow label="Credits" value={formatCredits(course.credits)} />
            <InfoRow label="Department" value={course.subject} />
            <InfoRow label="Semester" value={semesterLabel} />
            <InfoRow label="Campus" value={courseCampusName(campusCode)} />
            <InfoRow
              label="Sections"
              value={`${course.sections.length} ${
                course.sections.length === 1 ? "section" : "sections"
              }`}
            />
            <InfoRow
              label="Seats open"
              value={course.seatsOpen === null ? "Unknown" : course.seatsOpen > 0 ? String(course.seatsOpen) : "Full"}
            />
          </dl>
        </Card>

        <Card title="Prerequisites">
          <div className="mb-4 border-b border-[#e4ece7] pb-4">
            <h3 className="font-bold text-[#102e25]">Your eligibility</h3>
            {eligibility && (
              <div className="mt-2">
                <EligibilityIndicator result={eligibility} />
                <EligibilityExplanation result={eligibility} />
              </div>
            )}
            {historyState.status === "loading" && (
              <p className="mt-2 text-sm text-[#557166]">Checking academic history…</p>
            )}
            {historyState.status === "signed_out" && (
              <p className="mt-2 text-sm text-[#557166]"><Link href="/login" className="font-semibold text-[#21833c] underline">Log in</Link> and upload your academic history to check your eligibility.</p>
            )}
            <CourseEligibility state={historyState} />
          </div>
          <CourseRequirements
            course={{ ...course, description }}
            history={historyState.status === "signed_in" ? historyState.history : undefined}
            navigation={{ termCode, campusCode, semesterLabel }}
          />
        </Card>
      </div>

      {historyState.status === "signed_in" && campusCode === "MAN" && /^\d{4}(?:10|30|40)$/.test(termCode) && /^[A-Z]{2,5}$/.test(course.subject) && <CourseFriends key={`${course.subject}:${course.courseNumber}:${termCode}`} subject={course.subject} courseNumber={course.courseNumber} termCode={termCode} semesterLabel={semesterLabel} />}

      <section aria-labelledby="sections-title" className="mt-8">
        <h2
          id="sections-title"
          className="text-xl font-extrabold text-[#102e25] sm:text-2xl"
        >
          Sections
        </h2>

        {/* Phones: one card per section instead of a table that scrolls sideways. */}
        <ul aria-label="Sections" className="mt-3 space-y-3 sm:hidden">
          {course.sections.map((section) => (
            <li
              key={section.crn || section.section}
              className="rounded-2xl border border-[#dbe6df] bg-white px-4 py-3 text-sm text-[#21443a] shadow-[0_6px_20px_rgba(24,63,46,0.06)]"
            >
              <p className="font-bold text-[#102e25]">
                Section {section.section}
                <span className="ml-2 font-mono text-xs font-normal text-[#557166]">CRN {section.crn}</span>
              </p>
              <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6b8479]">Instructor</dt>
                <dd className="min-w-0 break-words"><Instructors section={section} campusCode={campusCode} /></dd>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6b8479]">When</dt>
                <dd className="min-w-0 break-words">{formatMeetings(section)}</dd>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6b8479]">Where</dt>
                <dd className="min-w-0 break-words">{formatLocation(section)}</dd>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6b8479]">Seats</dt>
                <dd>
                  {section.seatsAvailable ?? "Unknown"}
                  {section.maximumEnrollment !== null && ` / ${section.maximumEnrollment}`}
                </dd>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6b8479]">Waitlist</dt>
                <dd>{section.waitlistCount ?? "Unknown"}</dd>
              </dl>
            </li>
          ))}
        </ul>

        <div className="mt-3 hidden overflow-x-auto rounded-2xl border border-[#dbe6df] bg-white shadow-[0_6px_20px_rgba(24,63,46,0.06)] sm:block">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-[#f7fbf8] text-xs uppercase tracking-wide text-[#6b8479]">
              <tr>
                <th className="px-4 py-3 font-semibold">CRN</th>
                <th className="px-4 py-3 font-semibold">Section</th>
                <th className="px-4 py-3 font-semibold">Instructor</th>
                <th className="px-4 py-3 font-semibold">Days &amp; time</th>
                <th className="px-4 py-3 font-semibold">Location</th>
                <th className="px-4 py-3 font-semibold">Seats</th>
                <th className="px-4 py-3 font-semibold">Waitlist</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#e4ece7] text-[#21443a]">
              {course.sections.map((section) => (
                <tr key={section.crn || section.section}>
                  <td className="px-4 py-3 font-mono">{section.crn}</td>
                  <td className="px-4 py-3">{section.section}</td>
                  <td className="px-4 py-3">
                    <Instructors section={section} campusCode={campusCode} />
                  </td>
                  <td className="px-4 py-3">{formatMeetings(section)}</td>
                  <td className="px-4 py-3">{formatLocation(section)}</td>
                  <td className="px-4 py-3">
                    {section.seatsAvailable ?? "Unknown"}
                    {section.maximumEnrollment !== null &&
                      ` / ${section.maximumEnrollment}`}
                  </td>
                  <td className="px-4 py-3">
                    {section.waitlistCount ?? "Unknown"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[#dbe6df] bg-white px-6 py-5 shadow-[0_6px_20px_rgba(24,63,46,0.06)]">
      <h2 className="mb-3 text-xl font-extrabold text-[#102e25]">
        {title}
      </h2>
      {children}
    </section>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-2">
      <dt className="font-semibold text-[#3d5f53]">{label}</dt>
      <dd className="text-right text-[#21443a]">{value}</dd>
    </div>
  );
}

function Instructors({ section, campusCode }: { section: Section; campusCode: string }) {
  const instructors = section.instructors.map((person) => ({
    name: `${person.firstName} ${person.lastName}`.trim(),
    email: person.email,
  })).filter((person) => person.name);
  if (instructors.length === 0) return <>TBA</>;

  const names = [...new Set(instructors.map((person) => person.name))];
  const emailByName = Object.fromEntries(instructors.flatMap(({ name, email }) => email ? [[name, email]] : []));
  return <InstructorRatings names={names} campusCode={campusCode} emailByName={emailByName} />;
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
      className={`mt-6 rounded-2xl border px-6 py-10 text-center text-base ${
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
        meeting.startTime && `${meeting.startTime}–${meeting.endTime}`,
      ]
        .filter(Boolean)
        .join(" ")
    )
    .join("; ");
}

function formatLocation(section: Section): string {
  const places = section.meetings
    .map((meeting) =>
      [meeting.building, meeting.room].filter(Boolean).join(" ")
    )
    .filter(Boolean);

  return places.length > 0 ? [...new Set(places)].join("; ") : "TBA";
}

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();

  return items.filter((item) => {
    const k = key(item);

    if (!k || seen.has(k)) return false;

    seen.add(k);
    return true;
  });
}
