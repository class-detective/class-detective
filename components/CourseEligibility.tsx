import Link from "next/link";
import type { EligibilityHistoryState } from "./useEligibilityHistory";

export default function CourseEligibility({ state }: { state: EligibilityHistoryState }) {
  if (state.status === "error") return <p role="status" className="mt-3 text-sm text-[#80590d]">Academic history could not be loaded. Eligibility has not been checked.</p>;
  if (state.status !== "signed_in" || state.history.source !== "unavailable") return null;
  return <p className="mt-3 text-sm text-[#516f62]"><span>Academic history is not available yet. Eligibility has not been checked.</span> <Link href="/upload" className="font-semibold text-[#21833c] underline">Upload transcript</Link>.</p>;
}
