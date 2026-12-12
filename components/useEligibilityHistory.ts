"use client";

import { subscribeAccountRefresh, TRANSCRIPT_CHANGED } from "@/lib/accountRefresh";

import { useEffect, useState } from "react";
import type { EligibilityHistory } from "@/lib/eligibilityService";

export type EligibilityHistoryState =
  | { status: "loading" | "signed_out" | "error" }
  | { status: "signed_in"; history: EligibilityHistory };

export default function useEligibilityHistory(): EligibilityHistoryState {
  const [state, setState] = useState<EligibilityHistoryState>({ status: "loading" });

  useEffect(() => {
    let current: AbortController | undefined;
    async function load() {
      if (current && !current.signal.aborted) return;
      const controller = new AbortController();
      current = controller;
      try {
        const response = await fetch("/api/eligibility/history", { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setState({ status: "signed_out" });
          return;
        }
        if (!response.ok) throw new Error("Academic history unavailable.");
        const history: EligibilityHistory = await response.json();
        if (!controller.signal.aborted) setState({ status: "signed_in", history });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      } finally {
        if (current === controller) current = undefined;
      }
    }
    const unsubscribe = subscribeAccountRefresh(load, { events: [TRANSCRIPT_CHANGED] });
    return () => { unsubscribe(); current?.abort(); };
  }, []);

  return state;
}
