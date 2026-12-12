"use client";

import { subscribeAccountRefresh, TRANSCRIPT_CHANGED } from "@/lib/accountRefresh";

import AcademicStatusBadge from "@/components/AcademicStatusBadge";
import { academicStatuses } from "@/lib/academicGrades";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { SavedTranscript } from "@/lib/transcriptValidation";
import { academicCourseHref, filterCourses, groupCourses, summarizeCourses, type AcademicCourse, type HistoryFilter } from "./historyData";

type History = {
  courses: AcademicCourse[];
  sourceType: SavedTranscript["sourceType"];
  savedAt: string;
};

type HistoryState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; history: History | null };

const panel = "rounded-[24px] border border-[#dce9df] bg-white shadow-[0_12px_30px_rgba(22,62,43,0.06)]";
const primaryButton = "inline-flex items-center justify-center rounded-xl bg-[#21833c] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#176c30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]";

export default function AcademicHistoryContent() {
  const router = useRouter();
  const [state, setState] = useState<HistoryState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<HistoryFilter>("all");

  useEffect(() => {
    let current: AbortController | undefined;

    async function loadHistory() {
      if (current && !current.signal.aborted) return;
      const controller = new AbortController();
      current = controller;
      try {
        const response = await fetch("/api/transcript", { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) throw new Error("Academic history unavailable.");
        const body = (await response.json()) as { transcript: SavedTranscript | null };
        if (controller.signal.aborted) return;
        const saved = body.transcript;
        if (saved === null) {
          setState({ status: "ready", history: null });
          return;
        }
        if (!saved || !Array.isArray(saved.transcript?.courses)) throw new Error("Invalid transcript response.");
        const courses = saved.transcript.courses.map(({ term, subject, courseNumber, title, level, credits, grade, status }) => ({ term, subject, courseNumber, title, level, credits, grade, status }));
        setState({ status: "ready", history: { courses, sourceType: saved.sourceType, savedAt: saved.savedAt } });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      } finally {
        if (current === controller) current = undefined;
      }
    }

    const unsubscribe = subscribeAccountRefresh(loadHistory, { events: [TRANSCRIPT_CHANGED] });
    return () => { unsubscribe(); current?.abort(); };
  }, [attempt, router]);

  const history = state.status === "ready" ? state.history : null;
  const summary = summarizeCourses(history?.courses ?? []);
  const visibleCourses = filterCourses(history?.courses ?? [], search, filter);
  const groups = groupCourses(visibleCourses);

  return (
    <main className="w-full flex-1 bg-[#f0f6f1] text-[#102e25]">
      <section className="border-b border-[#dce9df] bg-[#f9fcf9]">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-6 py-12 sm:px-8 sm:py-14 lg:flex-row lg:items-center lg:justify-between lg:px-16">
          <div>
            <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Academic History</h1>
            <p className="mt-3 max-w-[720px] text-base leading-relaxed text-[#516f62] sm:text-lg">Review your course attempts, grades, and academic progress.</p>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[1440px] px-6 pb-20 pt-10 sm:px-8 lg:px-16 lg:pb-24">
        {state.status === "loading" ? (
          <div className={`${panel} p-8 text-center text-[#516f62]`}><p role="status">Loading your academic history...</p></div>
        ) : state.status === "error" ? (
          <section className={`${panel} p-8 text-center`} aria-labelledby="history-error">
            <h2 id="history-error" className="text-2xl font-extrabold">Unable to load academic history</h2>
            <p role="alert" className="mt-3 text-sm text-[#516f62]">We couldn&apos;t retrieve your saved transcript. Please try again.</p>
            <button type="button" className={`${primaryButton} mt-5`} onClick={() => { setState({ status: "loading" }); setAttempt((value) => value + 1); }}>Try again</button>
          </section>
        ) : !history ? (
          <section className={`${panel} p-8 text-center sm:p-12`} aria-labelledby="history-empty">
            <h2 id="history-empty" className="text-2xl font-extrabold">No transcript saved yet</h2>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[#516f62]">Upload a PDF or CSV transcript and save it to your profile to see your academic history here.</p>
            <Link href="/upload" className={`${primaryButton} mt-5`}>Upload transcript</Link>
          </section>
        ) : (
          <>
            <section className={`${panel} overflow-hidden`} aria-labelledby="saved-history-title">
              <div className="h-2 bg-[#0a2d26]" />
              <div className="flex flex-wrap items-center justify-between gap-4 p-6 sm:px-8">
                <div>
                  <h2 id="saved-history-title" className="text-xl font-extrabold">Saved transcript</h2>
                  <p className="mt-1 text-sm text-[#516f62]">{history.sourceType.toUpperCase()} · Last saved {new Date(history.savedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</p>
                </div>
                <Link href="/upload" className={primaryButton}>Upload new transcript</Link>
              </div>
            </section>

            <section aria-label="Academic summary" className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[["Course records", summary.total], ["Completed courses", summary.completed], ["In-progress courses", summary.inProgress], ["Credits listed", summary.credits]].map(([label, value]) => (
                <div key={label} className={`${panel} px-5 py-5`}>
                  <p className="text-3xl font-extrabold tabular-nums">{value}</p>
                  <p className="mt-1.5 text-sm font-semibold text-[#516f62]">{label}</p>
                </div>
              ))}
            </section>
            <p className="mt-3 text-xs leading-relaxed text-[#516f62]">Completed courses count each passed course code once. All attempts remain in your history. Credits listed include all records, not just earned credits.</p>

            <section className={`${panel} mt-8 p-5 sm:p-7`} aria-labelledby="history-courses-title">
              <h2 id="history-courses-title" className="text-2xl font-extrabold tracking-tight">Courses by Semester</h2>
              <div className="mt-3 h-1 w-14 rounded-full bg-[#64b66a]" aria-hidden="true" />
              <p className="mt-3 text-xs leading-relaxed text-[#516f62]">Course links open the default UH Mānoa catalog for reference, not the historical offering. Transfer records are not linked.</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_220px]">
                <label className="text-sm font-semibold text-[#516f62]">Search courses
                  <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Course code or title" className="mt-1.5 block w-full rounded-xl border border-[#b7cdbd] bg-white px-4 py-2.5 font-normal text-[#102e25] focus-visible:outline-2 focus-visible:outline-[#21833c]" />
                </label>
                <label className="text-sm font-semibold text-[#516f62]">Course status
                  <select value={filter} onChange={(event) => setFilter(event.target.value as HistoryFilter)} className="mt-1.5 block w-full rounded-xl border border-[#b7cdbd] bg-white px-4 py-2.5 font-normal text-[#102e25] focus-visible:outline-2 focus-visible:outline-[#21833c]">
                    <option value="all">All courses</option>
                    {Object.entries(academicStatuses).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>
              <p className="mt-4 text-sm text-[#516f62]" aria-live="polite">Showing {visibleCourses.length} of {summary.total} courses</p>
              {groups.length === 0 ? (
                <div className="mt-5 rounded-xl bg-[#f5faf5] p-6 text-center">
                  <p className="font-semibold">{summary.total ? "No courses match your filters." : "There are no courses in this transcript."}</p>
                  {summary.total > 0 && <button type="button" onClick={() => { setSearch(""); setFilter("all"); }} className="mt-3 text-sm font-bold text-[#236a3c] underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236a3c]">Clear filters</button>}
                </div>
              ) : (
                <div className="mt-5 space-y-5">
                  {groups.map(({ term, courses }) => (
                    <section key={term} aria-label={term} className="overflow-hidden rounded-xl border border-[#d4e2d7]">
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#edf5ee] px-4 py-4 sm:px-5">
                        <h3 className="text-lg font-extrabold">{term}</h3>
                        <p className="text-sm font-semibold text-[#516f62]">{courses.length} {courses.length === 1 ? "course" : "courses"} · {summarizeCourses(courses).credits} credits listed</p>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm sm:min-w-[540px]" aria-label={`${term} courses`}>
                          <thead className="border-b border-[#e0e9e2] bg-[#f9fcf9] text-[#516f62]">
                            <tr>{["Course", "Credits", "Grade", "Status"].map((heading) => <th scope="col" key={heading} className={`px-4 py-3 font-semibold ${heading === "Credits" || heading === "Grade" ? "hidden sm:table-cell" : ""}`}>{heading}</th>)}</tr>
                          </thead>
                          <tbody className="divide-y divide-[#e0e9e2]">
                            {courses.map((course, index) => {
                              const href = academicCourseHref(course);
                              const courseName = <><span className="block font-bold">{course.subject} {course.courseNumber}</span><span className="mt-1 block break-words text-xs leading-relaxed">{course.title}</span></>;
                              return (
                              <tr key={index} className="align-top">
                                <td className="px-4 py-3">{href ? <Link href={href} className="block rounded-sm text-[#236a3c] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]">{courseName}</Link> : <div>{courseName}</div>}{/* Phones fold credits and grade into this cell instead of scrolling sideways. */}<p className="mt-1 text-xs text-[#21443a] sm:hidden"><span className="tabular-nums">{course.credits}</span> {course.credits === 1 ? "credit" : "credits"} · Grade <span className="font-semibold">{course.grade || "—"}</span></p>{course.level.toLowerCase() === "transfer" && <span className="mt-2 inline-block rounded-full bg-[#edf5ee] px-2 py-0.5 text-xs font-semibold text-[#516f62]">Transfer</span>}</td>
                                <td className="hidden px-4 py-3 tabular-nums sm:table-cell">{course.credits}</td>
                                <td className="hidden px-4 py-3 font-semibold sm:table-cell">{course.grade || "—"}</td>
                                <td className="whitespace-nowrap px-4 py-3"><AcademicStatusBadge course={course} /></td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
