"use client";

import { subscribeAccountRefresh, FRIENDS_CHANGED, SHARING_CHANGED, TRANSCRIPT_CHANGED, SOCIAL_REFRESH_MS, notifyAccountChange } from "@/lib/accountRefresh";

import CachedCourseNotice from "@/components/CachedCourseNotice";
import Link from "next/link";
import DepartmentPicker from "@/app/planner/DepartmentPicker";
import { useEffect, useRef, useState } from "react";
import { courseHref } from "@/lib/courseInfo";
import { cachedAtFromHeaders } from "@/lib/courseSnapshot";
import { fetchPublishedTerms, latestReferenceTerm, termLabel } from "@/app/planner/courseData";

type Sharing = { sharing: boolean; friendSharing: boolean };
type SharedCourse = { subject: string; courseNumber: string; title: string; status: "eligible" | "after_current" };
type Result =
  | ({ status: "not_sharing" } & Sharing)
  | ({ status: "missing_transcript"; missing: "you" | "friend" | "both" } & Sharing)
  | ({ status: "ready"; courses: SharedCourse[]; cachedAt?: string } & Sharing);

const panel = "rounded-2xl border border-[#d4e2d7] bg-white p-5 shadow-sm sm:p-7";
const primary = "rounded-xl bg-[#21833c] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#176c30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c] disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "rounded-xl border border-[#b7cdbd] px-4 py-3 text-sm font-bold text-[#215735] transition hover:bg-[#edf5ee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c] disabled:cursor-not-allowed disabled:opacity-50";
const field = "mt-2 w-full rounded-lg border border-[#bfcec5] bg-[#fbfdfb] px-3 py-3 text-sm focus:outline-2 focus:outline-[#21833c] disabled:opacity-50";
const note = "rounded-lg bg-[#f5faf5] p-3 text-sm text-[#516f62]";

async function readError(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? fallback;
}

/** "Classes you can take together": opt-in eligibility sharing with one friend (#65). */
export default function SharedEligibility({ friendId, friendName, refreshVersion = 0, onBusyChange }: { friendId: string; friendName: string; refreshVersion?: number; onBusyChange?: (busy: boolean) => void }) {
  const firstName = friendName.split(" ")[0];
  const url = `/api/friends/${encodeURIComponent(friendId)}/eligibility`;
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const [loadError, setLoadError] = useState("");
  const [updating, setUpdating] = useState(false);
  const busy = useRef(false);
  const permissionRequest = useRef<AbortController | null>(null);
  const searchRequest = useRef<AbortController | null>(null);
  const [terms, setTerms] = useState<string[]>([]);
  const [term, setTerm] = useState("");
  const [subject, setSubject] = useState("ICS");
  const [subjectList, setSubjectList] = useState<{ term: string; codes: string[]; failed: boolean; cachedAt: string | null } | null>(null);
  const [subjectAttempt, setSubjectAttempt] = useState(0);
  const bothSharing = sharing?.sharing === true && sharing.friendSharing;
  const currentSubjects = subjectList?.term === term ? subjectList : null;
  const subjectsLoading = !currentSubjects;
  const subjectAvailable = Boolean(currentSubjects) && /^[A-Z]{2,5}$/.test(subject);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<{ term: string; subject: string; data: Result } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let initial = true;
    async function loadSharing() {
      if ((busy.current && !searchRequest.current?.signal.aborted) || permissionRequest.current) return;
      const controller = new AbortController();
      permissionRequest.current = controller;
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(await readError(response, "Unable to load eligibility sharing."));
        const next = (await response.json()) as Sharing;
        if (controller.signal.aborted) return;
        setSharing(next);
        setLoadError("");
        if (initial || !next.sharing || !next.friendSharing) setResult(null);
        initial = false;
      } catch (cause) {
        if (!controller.signal.aborted) {
          setSharing(null);
          setResult(null);
          setLoadError(cause instanceof Error ? cause.message : "Unable to load eligibility sharing.");
        }
      } finally {
        if (permissionRequest.current === controller) permissionRequest.current = null;
      }
    }
    const invalidateResults = () => { searchRequest.current?.abort(); setResult(null); };
    const unsubscribe = subscribeAccountRefresh(loadSharing, { events: [FRIENDS_CHANGED, SHARING_CHANGED], interval: SOCIAL_REFRESH_MS });
    window.addEventListener(TRANSCRIPT_CHANGED, invalidateResults);
    return () => {
      unsubscribe();
      permissionRequest.current?.abort();
      permissionRequest.current = null;
      searchRequest.current?.abort();
      window.removeEventListener(TRANSCRIPT_CHANGED, invalidateResults);
    };
  }, [url, refreshVersion]);

  useEffect(() => {
    let active = true;
    void fetchPublishedTerms().then((info) => {
      if (!active) return;
      setTerms([...info.terms].sort().reverse());
      setTerm((current) => current || latestReferenceTerm(info));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!bothSharing || !term) return;
    const controller = new AbortController();
    async function loadSubjects() {
      try {
        const response = await fetch(`/api/subjects?${new URLSearchParams({ termCode: term, campusCode: "MAN" })}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Subjects unavailable");
        const data: unknown = await response.json();
        if (!Array.isArray(data) || !data.every((code) => typeof code === "string")) throw new Error("Invalid subjects response");
        const codes = [...new Set((data as string[]).filter((code) => /^[A-Z]{2,5}$/.test(code)))].sort();
        if (controller.signal.aborted) return;
        setSubjectList({ term, codes, failed: false, cachedAt: cachedAtFromHeaders(response.headers) });
        setSubject((current) => /^[A-Z]{2,5}$/.test(current) ? current : codes.includes("ICS") ? "ICS" : codes[0] ?? "");
      } catch {
        if (!controller.signal.aborted) setSubjectList({ term, codes: [], failed: true, cachedAt: null });
      }
    }
    void loadSubjects();
    return () => controller.abort();
  }, [bothSharing, term, subjectAttempt]);

  async function toggleSharing() {
    if (!sharing || busy.current) return;
    permissionRequest.current?.abort();
    permissionRequest.current = null;
    busy.current = true;
    onBusyChange?.(true);
    setUpdating(true);
    setError("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ share: !sharing.sharing }) });
      if (!response.ok) throw new Error(await readError(response, "Unable to update eligibility sharing."));
      setSharing((await response.json()) as Sharing);
      setResult(null);
      notifyAccountChange(SHARING_CHANGED);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update eligibility sharing.");
    } finally {
      busy.current = false;
      onBusyChange?.(false);
      setUpdating(false);
    }
  }

  async function findClasses(event: React.FormEvent) {
    event.preventDefault();
    const subjectCode = subject.trim().toUpperCase();
    if (!term || !subjectAvailable || busy.current) {
      setError("Enter a department code such as ICS or MATH.");
      return;
    }
    permissionRequest.current?.abort();
    permissionRequest.current = null;
    busy.current = true;
    onBusyChange?.(true);
    const controller = new AbortController();
    searchRequest.current = controller;
    setSearching(true);
    setResult(null);
    setError("");
    try {
      const response = await fetch(`${url}?termCode=${term}&subjectCode=${subjectCode}`, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(await readError(response, "Unable to find classes. Please try again."));
      const data = (await response.json()) as Result;
      if (controller.signal.aborted) return;
      setSharing({ sharing: data.sharing, friendSharing: data.friendSharing });
      setResult({ term, subject: subjectCode, data });
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to find classes. Please try again.");
    } finally {
      busy.current = false;
      onBusyChange?.(false);
      searchRequest.current = null;
      setSearching(false);
    }
  }

  const data = result?.data;

  return (
    <section className={`${panel} mt-5`} aria-labelledby="shared-eligibility-heading">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-8">
        <div>
          <h2 id="shared-eligibility-heading" className="text-xl font-bold">Classes you can take together</h2>
          <p className="mt-1 text-sm text-[#516f62]">See which classes you and {firstName} are both eligible for, based on your saved transcripts.</p>
          <p className="mt-2 text-xs leading-relaxed text-[#516f62]">Only the matching classes are shared. Neither of you can see the other&apos;s grades or course history, and you can stop sharing at any time.</p>
        </div>
        <div className="min-w-0">
          {loadError ? <p role="alert" className="text-sm text-red-800">{loadError}</p> : !sharing ? <p className="text-sm text-[#516f62]">Loading…</p> : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => void toggleSharing()} disabled={updating || searching} aria-pressed={sharing.sharing} className={sharing.sharing ? secondary : primary}>
                  {updating ? "Updating…" : sharing.sharing ? "Stop sharing eligibility" : "Share my eligibility"}
                </button>
              </div>
              <p role="status" className="mt-3 text-sm text-[#516f62]">
                {bothSharing
                  ? `You and ${firstName} are both sharing eligibility.`
                  : sharing.sharing
                    ? `You're sharing. ${firstName} hasn't shared their eligibility with you yet.`
                    : sharing.friendSharing
                      ? `${firstName} is sharing with you. Share yours to see classes you can take together.`
                      : `Neither of you is sharing eligibility yet.`}
              </p>
            </>
          )}
        </div>
      </div>

      {bothSharing && (
        <form onSubmit={(event) => void findClasses(event)} className="mt-5 grid items-start gap-3 border-t border-[#e0e9e2] pt-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div className="min-w-0 basis-44">
            <label className="block text-sm font-semibold" htmlFor="together-term">Semester to search</label>
            <select id="together-term" value={term} disabled={searching || updating || !terms.length} onChange={(event) => { setTerm(event.target.value); setSubjectList(null); setResult(null); setError(""); }} className={field}>
              {terms.map((code) => <option key={code} value={code}>{termLabel(code)}</option>)}
            </select>
          </div>
          <div className="min-w-0 basis-32">
            {currentSubjects?.failed ? (
              <>
                <label className="block text-sm font-semibold" htmlFor="together-subject">Department code</label>
                <input id="together-subject" value={subject} maxLength={5} disabled={searching || updating} onChange={(event) => { setSubject(event.target.value.toUpperCase()); setResult(null); setError(""); }} className={`${field} uppercase`} />
                <p className="mt-1 text-xs text-[#516f62]">Department list unavailable. Enter a code or <button type="button" disabled={searching || updating} onClick={() => { setSubjectList(null); setResult(null); setError(""); setSubjectAttempt((value) => value + 1); }} className="font-semibold underline">retry</button>.</p>
              </>
            ) : (
              <DepartmentPicker key={term} value={subjectAvailable ? subject : ""} options={[...new Set([...(currentSubjects?.codes ?? []), ...(subjectAvailable ? [subject] : [])])].sort()} disabled={searching || updating || subjectsLoading} onChange={(code) => { setSubject(code); setResult(null); setError(""); }} fieldClass={field} />
            )}
          </div>
          <button type="submit" disabled={searching || updating || !term || !subjectAvailable} className={`${primary} sm:mt-6`}>{searching ? "Finding classes…" : "Find classes"}</button>
        </form>
      )}

      {bothSharing && currentSubjects?.cachedAt && <CachedCourseNotice cachedAt={currentSubjects.cachedAt} subjectList className="mt-3" />}
      {error && <p role="alert" className="mt-4 rounded-lg border border-[#f0caca] bg-[#fff0f0] p-3 text-sm text-[#991b1b]">{error}</p>}

      {bothSharing && data && result && (
        <div className="mt-5" aria-live="polite">
          <div className="mb-3 flex justify-end"><button type="button" className={secondary} disabled={updating || searching} onClick={() => { setResult(null); setError(""); }}>Clear results</button></div>
          {data.status === "ready" && data.cachedAt && <CachedCourseNotice cachedAt={data.cachedAt} className="mb-3" />}
          {data.status === "missing_transcript" ? (
            <p className={note}>
              {data.missing === "friend"
                ? `${firstName} hasn't saved a transcript yet.`
                : <>{data.missing === "both" ? `Neither of you has saved a transcript yet. ` : ""}Save your transcript on the <Link href="/upload" className="font-semibold text-[#21833c] underline">Upload page</Link> first.</>}
            </p>
          ) : data.status === "ready" && data.courses.length === 0 ? (
            <p className={note}>No {result.subject} classes in {termLabel(result.term)} that you&apos;re both eligible for.</p>
          ) : data.status === "ready" ? (
            <>
              <p className="text-sm font-semibold">{data.courses.length} {result.subject} {data.courses.length === 1 ? "class" : "classes"} in {termLabel(result.term)} you can take together</p>
              <ul className="mt-3 divide-y divide-[#e0e9e2]">
                {data.courses.map((course) => (
                  <li key={`${course.subject}-${course.courseNumber}`} className="py-1">
                    <a href={courseHref(course.subject, course.courseNumber, { termCode: result.term, campusCode: "MAN" })} target="_blank" rel="noopener noreferrer" className="group flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2 transition hover:bg-[#f0f6f1] focus-visible:outline-2 focus-visible:outline-[#236a3c]">
                      <span className="min-w-0">
                        <span className="block font-bold group-hover:text-[#287344] group-hover:underline">{course.subject} {course.courseNumber}</span>
                        <span className="block text-xs text-[#516f62]">{course.title}</span>
                      </span>
                      {course.status === "after_current" && <span className="rounded-full bg-[#fff6dc] px-2.5 py-1 text-xs font-semibold text-[#7a5a00]">After current courses</span>}
                    </a>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-[#516f62]">&quot;After current courses&quot; means one of you still needs to finish a course in progress. Classes that need instructor consent or manual review aren&apos;t listed.</p>
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
