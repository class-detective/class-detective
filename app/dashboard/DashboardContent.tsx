"use client";

import { subscribeAccountRefresh, notifyAccountChange, PROFILE_CHANGED, notifyFriendCount, TRANSCRIPT_CHANGED, PLANS_CHANGED, FRIENDS_CHANGED, SOCIAL_REFRESH_MS } from "@/lib/accountRefresh";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { friendRouteKey } from "../friends/[id]/friendPlanService";
import { courseCodeHref, parseCourseKey, courseTermFromSemester } from "@/lib/courseInfo";
import { MAJORS } from "@/lib/majors";
import { readAcademicSummary, readFriendsSummary, readSavedPlans } from "./dashboardData";

type AccountProfile = {
  email: string;
  fullName: string | null;
  major: string | null;
};

type ProfileState =
  | { status: "loading" }
  | { status: "ready"; profile: AccountProfile }
  | { status: "error" };

function readProfile(value: unknown): AccountProfile | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const user = (value as Record<string, unknown>).user;

  if (typeof user !== "object" || user === null || Array.isArray(user)) {
    return null;
  }

  const account = user as Record<string, unknown>;

  if (typeof account.email !== "string") {
    return null;
  }

  return {
    email: account.email,
    fullName: typeof account.fullName === "string" ? account.fullName : null,
    major: typeof account.major === "string" ? account.major : null,
  };
}

type LoadState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error" };

function useDashboardData<T>(url: string, parse: (value: unknown) => T) {
  const router = useRouter();
  const [state, setState] = useState<LoadState<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current: AbortController | undefined;
    async function load() {
      if (current && !current.signal.aborted) return;
      const controller = new AbortController();
      current = controller;
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
        const data = parse(await response.json());
        if (!controller.signal.aborted) {
          setState({ status: "ready", data });
          if (url === "/api/friends" && data && typeof data === "object" && "incomingCount" in data && typeof data.incomingCount === "number") notifyFriendCount(data.incomingCount);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error(`Unable to load ${url}:`, error);
          setState({ status: "error" });
        }
      } finally {
        if (current === controller) current = undefined;
      }
    }
    const unsubscribe = subscribeAccountRefresh(load, { events: [url === "/api/transcript" ? TRANSCRIPT_CHANGED : url === "/api/planner" ? PLANS_CHANGED : FRIENDS_CHANGED], interval: url === "/api/friends" ? SOCIAL_REFRESH_MS : 0 });
    return () => { unsubscribe(); current?.abort(); };
  }, [url, parse, router, attempt]);

  function retry() {
    setState({ status: "loading" });
    setAttempt((previous) => previous + 1);
  }

  return { state, retry };
}

const primary = "rounded-xl bg-[#21833c] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#176c30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]";
const secondary = "rounded-xl border border-[#b7cdbd] px-4 py-2.5 text-sm font-bold text-[#236a3c] transition hover:bg-[#edf4ee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236a3c]";
const panel = "mt-7 rounded-[24px] border border-[#dce9df] bg-white px-6 py-7 shadow-[0_12px_30px_rgba(22,62,43,0.06)] sm:px-8";
const previewLimit = 5;

function SectionFeedback({ status, label, retry }: { status: "loading" | "error"; label: string; retry: () => void }) {
  return status === "loading" ? (
    <p role="status" className="mt-5 text-sm text-[#516f62]">Loading {label}...</p>
  ) : (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#f0caca] bg-[#fff0f0] p-4">
      <p role="alert" className="text-sm text-[#991b1b]">Unable to load {label}.</p>
      <button type="button" className={secondary} onClick={retry}>Try again</button>
    </div>
  );
}

export default function DashboardContent() {
  const router = useRouter();
  const [profileState, setProfileState] = useState<ProfileState>({ status: "loading" });

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const response = await fetch("/api/auth/session", { cache: "no-store" });

        if (response.status === 401) {
          if (active) router.replace("/login");
          return;
        }

        if (!response.ok) {
          throw new Error(`Session lookup failed with status ${response.status}`);
        }

        const profile = readProfile(await response.json());

        if (!profile) {
          throw new Error("Session response did not include an account email.");
        }

        if (active) setProfileState({ status: "ready", profile });
      } catch (error) {
        console.error("Unable to load dashboard account details:", error);
        if (active) setProfileState({ status: "error" });
      }
    }

    const unsubscribe = subscribeAccountRefresh(loadProfile, { events: [PROFILE_CHANGED] });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [router]);

  if (profileState.status === "loading") {
    return (
      <main className="flex w-full flex-1 items-center justify-center bg-[#f0f6f1] px-6 py-24 text-[#516f62]">
        <p role="status">Loading your dashboard...</p>
      </main>
    );
  }

  if (profileState.status === "error") {
    return (
      <main className="flex w-full flex-1 items-center justify-center bg-[#f0f6f1] px-6 py-24 text-[#102e25]">
        <div className="max-w-lg text-center">
          <h1 className="text-2xl font-bold">Unable to load your dashboard</h1>
          <p className="mt-3 text-[#516f62]">We couldn&apos;t retrieve your account information. Please refresh the page and try again.</p>
        </div>
      </main>
    );
  }

  return <DashboardOverview key={profileState.profile.email} profile={profileState.profile} onProfileSaved={(profile) => setProfileState({ status: "ready", profile })} />;
}

function DashboardOverview({ profile, onProfileSaved }: { profile: AccountProfile; onProfileSaved: (profile: AccountProfile) => void }) {
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");
  const academic = useDashboardData("/api/transcript", readAcademicSummary);
  const social = useDashboardData("/api/friends", readFriendsSummary);
  const planner = useDashboardData("/api/planner", readSavedPlans);
  const displayName = profile.fullName?.trim() || "Student";
  const displayMajor = profile.major?.trim() || "Not provided yet";
  const history = academic.state.status === "ready" ? academic.state.data : null;
  const friends = social.state.status === "ready" ? social.state.data : null;
  const plans = planner.state.status === "ready" ? planner.state.data : null;


  return (
    <main className="w-full flex-1 bg-[#f0f6f1] text-[#102e25]">
      <section className="border-b border-[#dce9df] bg-[#f9fcf9]">
        <div className="mx-auto w-full max-w-[1440px] px-6 py-12 sm:px-8 sm:py-14 lg:px-16">
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
            Your Dashboard
          </h1>
          <p className="mt-3 max-w-[720px] text-base leading-relaxed text-[#516f62] sm:text-lg">
            An overview of your account, academic history, friends, and semester plans.
          </p>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[1440px] px-6 pb-20 pt-10 sm:px-8 lg:px-16 lg:pb-24">
        <section aria-labelledby="dashboard-overview-title" className="overflow-hidden rounded-[24px] border border-[#dce9df] bg-white shadow-[0_16px_45px_rgba(22,62,43,0.08)]">
          <div className="h-3 bg-[#0a2d26]" />
          <div className="flex flex-col gap-6 px-6 py-8 sm:px-9 md:flex-row md:items-center md:justify-between lg:px-11">
            <div>
              <h2 id="dashboard-overview-title" className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                {displayName}
              </h2>
              <p className="mt-1 text-sm text-[#516f62] sm:text-base">
                {profile.email}
              </p>
              {!editingProfile && <button type="button" className={`${secondary} mt-4`} onClick={() => { setProfileNotice(""); setEditingProfile(true); }}>Edit profile</button>}
              {profileNotice && <p role="status" className="mt-2 text-sm font-semibold text-[#236a3c]">{profileNotice}</p>}
            </div>
            <div className="rounded-xl border border-[#e3ede6] bg-[#f9fcf9] px-5 py-4 text-left md:min-w-[240px]">
              <p className="text-xs font-bold uppercase tracking-wider text-[#698578]">Major</p>
              <p className="mt-1 text-lg font-bold">{displayMajor}</p>
            </div>
          </div>
          {editingProfile && <EditProfileForm profile={profile} onCancel={() => setEditingProfile(false)} onSaved={(updated) => { onProfileSaved(updated); setEditingProfile(false); setProfileNotice("Profile updated."); }} />}
        </section>

        <section aria-labelledby="friends-title" className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 id="friends-title" className="text-2xl font-extrabold tracking-tight">Friends &amp; Shared Plans</h2>
              <span className="text-lg font-semibold tabular-nums text-[#516f62]">(<span data-testid="dashboard-stat-friends">{friends?.friends.length ?? "—"}</span>)</span>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/friends/requests" className={secondary}>Friend requests{friends && friends.incomingCount > 0 ? ` (${friends.incomingCount})` : ""}</Link>
              <Link href="/friends" className={primary}>View friends</Link>
            </div>
          </div>
          <div className="mt-3 h-1 w-14 rounded-full bg-[#64b66a]" aria-hidden="true" />
          {social.state.status !== "ready" ? (
            <SectionFeedback status={social.state.status} label="friends" retry={social.retry} />
          ) : social.state.data.friends.length === 0 ? (
            <div className="mt-5 flex items-start gap-4 rounded-xl bg-[#f5faf5] px-4 py-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#e4f3e6]">
                <Image src="/images/features/handshake.png" alt="" width={28} height={28} className="h-7 w-7 object-contain" />
              </div>
              <div>
                <p className="font-bold">Plan together</p>
                <p className="mt-1 text-sm leading-relaxed text-[#516f62]">You haven&apos;t added any friends yet. Visit your Friends page to enter a friend code or accept a request.</p>
              </div>
            </div>
          ) : (
            <>
              <ul className="mt-5 divide-y divide-[#e5eee7]">
                {social.state.data.friends.slice(0, previewLimit).map((friend) => (
                  <li key={friend.id} className="py-4">
                    <Link href={`/friends/${encodeURIComponent(friendRouteKey(friend))}`} className="group flex items-center justify-between gap-3 rounded-lg font-bold text-[#236a3c] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]">
                      <span className="min-w-0 break-words">{friend.name}</span><span aria-hidden="true">→</span>
                    </Link>
                    <p className="mt-1 break-words text-sm text-[#516f62]">{friend.major}</p>
                  </li>
                ))}
              </ul>
              {social.state.data.friends.length > previewLimit && <p className="mt-2 text-sm text-[#516f62]">Showing {previewLimit} of {social.state.data.friends.length} friends.</p>}
            </>
          )}
          <p className="mt-4 rounded-xl bg-[#f5faf5] p-3 text-sm text-[#516f62]">
            Manage semester-plan sharing from each friend&apos;s page. Friends can only view semesters you explicitly share.
          </p>
        </section>

        <section aria-labelledby="completed-courses-title" className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 id="completed-courses-title" className="text-2xl font-extrabold tracking-tight">Completed Courses</h2>
              <span className="text-lg font-semibold tabular-nums text-[#516f62]">(<span data-testid="dashboard-stat-completed-courses">{history?.completedCourses.length ?? "—"}</span>)</span>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/upload" className={secondary}>{history?.hasTranscript ? "Upload new transcript" : "Upload transcript"}</Link>
              <Link href="/academic-history" className={primary}>View Academic History</Link>
            </div>
          </div>
          <div className="mt-3 h-1 w-14 rounded-full bg-[#64b66a]" aria-hidden="true" />
          {academic.state.status !== "ready" ? (
            <SectionFeedback status={academic.state.status} label="academic history" retry={academic.retry} />
          ) : !academic.state.data.hasTranscript ? (
            <p className="mt-5 text-sm text-[#516f62]">No transcript saved yet. Upload a transcript to see your academic history.</p>
          ) : academic.state.data.completedCourses.length === 0 ? (
            <p className="mt-5 text-sm text-[#516f62]">Your saved transcript contains no passed courses yet.</p>
          ) : (
            <>
              <ul className="mt-5 divide-y divide-[#e5eee7]">
                {academic.state.data.completedCourses.slice(0, previewLimit).map((course, index) => (
                  <li key={`${course.term}-${course.code}-${index}`} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div className="min-w-0">
                      {!course.transfer && /^[A-Z]{2,5} \d{3}[A-Z]?$/.test(course.code) && parseCourseKey(course.code) ? <Link href={courseCodeHref(course.code)} className="block rounded-sm text-[#236a3c] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]"><p className="font-bold">{course.code}</p><p className="mt-1 break-words text-sm">{course.name}</p></Link> : <><p className="font-bold">{course.code}</p><p className="mt-1 break-words text-sm text-[#516f62]">{course.name}</p></>}
                      <p className="mt-1 text-xs text-[#698578]">{course.term}</p>
                    </div>
                    <span className="rounded-full bg-[#edf6ee] px-3 py-1 text-xs font-bold text-[#287346]">Completed</span>
                  </li>
                ))}
              </ul>
              {academic.state.data.completedCourses.length > previewLimit && <p className="mt-2 text-sm text-[#516f62]">Showing {previewLimit} of {academic.state.data.completedCourses.length} completed courses.</p>}
            </>
          )}
          {history?.hasTranscript && <p className="mt-3 text-xs text-[#516f62]">Each passed course code is counted once. View Academic History for every attempt.</p>}
          {history && history.inProgressCount > 0 && <p className="mt-4 text-sm text-[#516f62]">{history.inProgressCount} {history.inProgressCount === 1 ? "course" : "courses"} in progress. View your academic history for the full record.</p>}
        </section>

        <section aria-labelledby="saved-plans-title" className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 id="saved-plans-title" className="text-2xl font-extrabold tracking-tight">Saved Semester Plans</h2>
              <span className="text-lg font-semibold tabular-nums text-[#516f62]">(<span data-testid="dashboard-stat-saved-semester-plans">{plans?.length ?? "—"}</span>)</span>
            </div>
            <Link href="/planner" className={primary}>Open planner</Link>
          </div>
          <div className="mt-3 h-1 w-14 rounded-full bg-[#64b66a]" aria-hidden="true" />
          {planner.state.status !== "ready" ? (
            <SectionFeedback status={planner.state.status} label="semester plans" retry={planner.retry} />
          ) : planner.state.data.length === 0 ? (
            <p className="mt-5 text-sm text-[#516f62]">No saved semester plans yet. Open the planner to start planning your courses.</p>
          ) : (
            <>
              <ul className="mt-5 divide-y divide-[#e5eee7]">
                {planner.state.data.slice(0, previewLimit).map((semester, index) => (
                  <li key={`${semester.term}-${semester.year}-${index}`} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <Link href={`/planner?termCode=${courseTermFromSemester(`${semester.term} ${semester.year}`)}`} className="font-bold text-[#236a3c] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]">{semester.term} {semester.year} <span aria-hidden="true">→</span></Link>
                    <p className="text-sm text-[#516f62]">{semester.courses.length} {semester.courses.length === 1 ? "course" : "courses"} · {Number(semester.courses.reduce((sum, course) => sum + course.credits, 0).toFixed(2))} planned credits</p>
                  </li>
                ))}
              </ul>
              {planner.state.data.length > previewLimit && <p className="mt-2 text-sm text-[#516f62]">Showing {previewLimit} of {planner.state.data.length} saved semester plans.</p>}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function EditProfileForm({ profile, onCancel, onSaved }: { profile: AccountProfile; onCancel: () => void; onSaved: (profile: AccountProfile) => void }) {
  const [fullName, setFullName] = useState(profile.fullName ?? "");
  const [major, setMajor] = useState(profile.major ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const field = "mt-2 w-full rounded-lg border border-[#b7cdbd] bg-white px-3 py-2.5 text-[#102e25] focus-visible:outline-2 focus-visible:outline-[#21833c]";

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!MAJORS.includes(major)) {
      setError("Select a valid major.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/auth/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fullName, major }) });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Unable to save your profile.");
      const updated = readProfile(body);
      if (!updated) throw new Error("Unable to read the updated profile.");
      onSaved(updated);
      notifyAccountChange(PROFILE_CHANGED);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save your profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} aria-label="Edit profile" className="border-t border-[#dce9df] bg-[#f9fcf9] px-6 py-6 sm:px-9 lg:px-11">
      <h3 className="text-lg font-extrabold">Edit profile</h3>
      <p className="mt-1 text-sm text-[#516f62]">Your email, friend code, and existing friendships will stay the same.</p>
      <fieldset disabled={saving} className="mt-4 grid gap-4 sm:grid-cols-2 disabled:opacity-60">
        <label className="min-w-0 text-sm font-semibold">Display name<input className={`${field} block`} value={fullName} onChange={(event) => setFullName(event.target.value)} minLength={2} maxLength={100} required autoComplete="name" /></label>
        <MajorPicker major={major} onChange={setMajor} fieldClass={field} />
      </fieldset>
      {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="submit" className={`${primary} disabled:opacity-50`} disabled={saving || !MAJORS.includes(major)}>{saving ? "Saving…" : "Save changes"}</button>
        <button type="button" className={`${secondary} disabled:opacity-50`} disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}


function MajorPicker({ major, onChange, fieldClass }: { major: string; onChange: (major: string) => void; fieldClass: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  const filtered = MAJORS.filter((option) => option.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    function closeOutside(event: MouseEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("click", closeOutside);
    return () => document.removeEventListener("click", closeOutside);
  }, [open]);

  function closeAndFocus() {
    setOpen(false);
    trigger.current?.focus();
  }

  function selectMajor(option: string) {
    onChange(option);
    closeAndFocus();
  }

  return (
    <div
      ref={root}
      role="group"
      aria-labelledby={`${id}-label`}
      className="min-w-0"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeAndFocus();
        }
      }}
    >
      <span id={`${id}-label`} className="block text-sm font-semibold">Major</span>
      <button
        ref={trigger}
        type="button"
        aria-label="Major"
        aria-describedby={`${id}-value`}
        aria-expanded={open}
        aria-controls={open ? `${id}-picker` : undefined}
        className={`${fieldClass} flex items-center justify-between gap-3 text-left`}
        onClick={() => { setQuery(""); setOpen(!open); }}
      >
        <span id={`${id}-value`} className="min-w-0 break-words">{major || "Select your major"}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className={`h-4 w-4 shrink-0 fill-current transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
        </svg>
      </button>
      {major && !MAJORS.includes(major) && <p className="mt-1 text-xs text-[#516f62]">Choose an updated major before saving.</p>}
      {open && (
        <div id={`${id}-picker`} className="mt-2 overflow-hidden rounded-xl border border-[#cfddd4] bg-white shadow-lg">
          <div className="border-b border-[#e4ece7] p-2">
            <label htmlFor={`${id}-search`} className="sr-only">Search majors</label>
            <input
              ref={search}
              id={`${id}-search`}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (filtered.length === 1) selectMajor(filtered[0]);
                }
                if (event.key === "ArrowDown" && filtered.length > 0) {
                  event.preventDefault();
                  root.current?.querySelector<HTMLButtonElement>("[data-major-option]")?.focus();
                }
              }}
              placeholder="Search majors..."
              autoComplete="off"
              className="w-full rounded-lg border border-[#dbe6df] px-3 py-2.5 text-sm text-[#17382e] outline-none placeholder:text-[#82968c] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
            />
          </div>
          <div className="max-h-60 overflow-y-auto p-1" aria-label="Available majors" role="group">
            {filtered.length === 0 ? (
              <p role="status" className="px-3 py-4 text-center text-sm text-[#516f62]">No majors found.</p>
            ) : filtered.map((option) => (
              <button
                key={option}
                type="button"
                data-major-option
                onClick={() => selectMajor(option)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                  event.preventDefault();
                  const next = event.key === "ArrowDown" ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling;
                  if (next instanceof HTMLButtonElement) next.focus();
                  else if (event.key === "ArrowUp") search.current?.focus();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[#f0f6f1] focus-visible:outline-2 focus-visible:outline-[#278447] ${major === option ? "bg-[#e3f6df] font-bold text-[#1f6b37]" : "text-[#2c5246]"}`}
              >
                <span className="min-w-0 break-words">{option}</span>
                {major === option && <span aria-hidden="true" className="shrink-0">✓</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
