"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import CachedCourseNotice from "./CachedCourseNotice";

type Friend = { id: string; name: string };
type PlannedFriend = Friend & { provisional: boolean; section: string | null };
type EligibleFriend = Friend & { status: "eligible" | "after_current" };
type Plans = { friends: PlannedFriend[]; canCheckEligibility: boolean };
type Eligibility = { friends: EligibleFriend[]; cachedAt: string | null };
const linkClass = "font-bold text-[#236a3c] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]";
const buttonClass = "rounded-lg border border-[#b7cdbd] px-3 py-2 text-sm font-bold text-[#236a3c] hover:bg-[#edf4ee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c] disabled:opacity-50";

export default function CourseFriends({ subject, courseNumber, termCode, semesterLabel }: { subject: string; courseNumber: string; termCode: string; semesterLabel: string }) {
  const url = `/api/courses/friends?${new URLSearchParams({ courseKey: `${subject}-${courseNumber}`, termCode, campusCode: "MAN" })}`;
  const [plans, setPlans] = useState<Plans | null>(null);
  const [planError, setPlanError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [eligibilityError, setEligibilityError] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Friend information unavailable");
        const data: Plans = await response.json();
        if (!controller.signal.aborted) setPlans(data);
      } catch {
        if (!controller.signal.aborted) setPlanError(true);
      }
    })();
    return () => controller.abort();
  }, [url, attempt]);

  function refreshPlans() {
    setPlans(null);
    setPlanError(false);
    setEligibility(null);
    setEligibilityError(false);
    setAttempt((value) => value + 1);
  }

  async function checkEligibility() {
    setChecking(true);
    setEligibility(null);
    setEligibilityError(false);
    try {
      const response = await fetch(`${url}&mode=eligibility`, { cache: "no-store" });
      if (!response.ok) throw new Error("Shared eligibility unavailable");
      setEligibility(await response.json() as Eligibility);
    } catch {
      setEligibilityError(true);
    } finally {
      setChecking(false);
    }
  }

  return (
    <section aria-labelledby="course-friends-title" className="mt-8 rounded-2xl border border-[#dbe6df] bg-white px-5 py-5 shadow-[0_6px_20px_rgba(24,63,46,0.06)] sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="course-friends-title" className="text-xl font-extrabold text-[#102e25]">Your friends</h2>
          <p className="mt-1 text-sm text-[#557166]">Plan together for {semesterLabel}. Only shared information is shown.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {plans && <button type="button" className={buttonClass} disabled={checking} onClick={refreshPlans}>Refresh shared info</button>}
          <Link href="/friends" className={`${linkClass} text-sm`}>View friends →</Link>
        </div>
      </div>
      {planError ? <div className="mt-3 flex flex-wrap items-center gap-3"><p className="text-sm text-[#557166]">Unable to load shared plans.</p><button type="button" className={buttonClass} onClick={refreshPlans}>Try again</button></div> : !plans ? <p className="mt-3 text-sm text-[#557166]">Checking shared plans…</p> : plans.friends.length ? (
        <ul className="mt-3 divide-y divide-[#e4ece7]">
          {plans.friends.map((friend) => <li key={friend.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><Link href={`/friends/${encodeURIComponent(friend.id)}`} className={linkClass}>{friend.name}</Link><span className="text-sm text-[#516f62]">{friend.provisional ? "Planning to take this course (provisional)" : `Planning to take this course${friend.section ? ` · Section ${friend.section}` : ""}`}</span></li>)}
        </ul>
      ) : <p className="mt-3 text-sm text-[#557166]">No friends have shared plans containing this course for this semester.</p>}
      {plans && !plans.canCheckEligibility && <p className="mt-3 text-sm text-[#557166]">To check shared eligibility, both friends need to opt in. <Link href="/friends" className={`${linkClass} underline`}>Manage eligibility sharing</Link> from a friend&apos;s page.</p>}
      {plans?.canCheckEligibility && <div className="mt-4 border-t border-[#e4ece7] pt-4">
        <div className="flex flex-wrap items-center gap-3"><button type="button" className={buttonClass} disabled={checking} onClick={() => void checkEligibility()}>{checking ? "Checking…" : "Check shared eligibility"}</button>{eligibility && <button type="button" className={buttonClass} onClick={() => setEligibility(null)}>Clear eligibility results</button>}</div>
        <p className="mt-2 text-xs text-[#557166]">Only friends who mutually share eligibility are considered. Results are estimates, not enrollment approval.</p>
        {eligibilityError && <p className="mt-3 text-sm text-red-800">Unable to check eligibility. Please try again.</p>}
        {eligibility && <div className="mt-3" aria-live="polite">
          {eligibility.cachedAt && <CachedCourseNotice cachedAt={eligibility.cachedAt} className="mb-3" />}
          {eligibility.friends.length ? <ul className="divide-y divide-[#e4ece7]">{eligibility.friends.map((friend) => <li key={friend.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><Link href={`/friends/${encodeURIComponent(friend.id)}`} className={linkClass}>{friend.name}</Link><span className="text-sm font-semibold text-[#236a3c]">{friend.status === "eligible" ? "Both estimated eligible" : "After current courses"}</span></li>)}</ul> : <p className="text-sm text-[#557166]">No shared eligibility matches for this course. Both students need a saved transcript and must meet the identified requirements.</p>}
        </div>}
      </div>}
    </section>
  );
}
