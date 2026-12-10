"use client";

import { useEffect, useState } from "react";
import { RMP_CAMPUSES } from "@/lib/rmpCampuses";

type ProfessorRating = {
  name: string;
  rating: number | null;
  numRatings: number | null;
  profileUrl: string;
};

export default function InstructorRatings({
  names,
  campusCode,
}: {
  names: string[];
  campusCode: string;
}) {
  const namesKey = [...new Set(names.map((name) => name.trim()).filter(Boolean))].join("\0");
  const requestKey = `${campusCode}\u0001${namesKey}`;
  const [result, setResult] = useState<{
    key: string;
    ratings: Record<string, ProfessorRating>;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!namesKey) return;

    const controller = new AbortController();
    const instructorNames = namesKey.split("\0");

    async function loadRatings() {
      try {
        const response = await fetch("/api/rmp/ratings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ campusCode, instructors: instructorNames }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Rating lookup failed.");

        const result = await response.json() as { ratings?: ProfessorRating[] };
        if (!Array.isArray(result.ratings)) throw new Error("Unexpected rating response.");
        setResult({
          key: requestKey,
          ratings: Object.fromEntries(result.ratings.map((rating) => [rating.name, rating])),
          failed: false,
        });
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        setResult({ key: requestKey, ratings: {}, failed: true });
      }
    }

    void loadRatings();
    return () => controller.abort();
  }, [campusCode, namesKey, requestKey]);

  const campus = RMP_CAMPUSES.find((item) => item.code === campusCode);
  const currentResult = result?.key === requestKey ? result : null;
  const ratings = currentResult?.ratings ?? {};
  const lookupState = !namesKey ? "ready" : !currentResult ? "loading" : currentResult.failed ? "failed" : "ready";

  return (
    <>
      {names.map((name, index) => {
        const rating = ratings[name.trim()];
        const searchUrl = campus
          ? `https://www.ratemyprofessors.com/search/professors/${campus.rmpSchoolId}?q=${encodeURIComponent(name.trim())}`
          : `https://www.ratemyprofessors.com/search/professors?query=${encodeURIComponent(name.trim())}`;
        const ratingLabel = rating?.rating !== null && rating?.rating !== undefined
          ? `Rating ${rating.rating.toFixed(1)} out of 5`
          : lookupState === "failed" ? "Rating unavailable" : "No rating available";
        return (
          <span key={`${name}-${index}`} className="inline-flex items-baseline gap-1">
            {index > 0 && ", "}
            <a
              href={rating?.profileUrl ?? searchUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`View ${name} on Rate My Professors`}
              aria-label={`${name}, view on Rate My Professors`}
              className="text-inherit underline decoration-dotted underline-offset-2 hover:text-[#236a3c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236a3c]"
            >
              {name}
            </a>
            <span
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1 py-1 text-xs font-semibold ${
                rating?.rating !== null && rating?.rating !== undefined
                  ? "bg-[#e3f6df] text-[#1f6b37]"
                  : "bg-[#f3f6f3] text-[#516f62]"
              }`}
              aria-label={`Rate My Professors: ${ratingLabel}`}
              title="Rate My Professors rating"
            >
              <span aria-hidden="true" className="text-[9px] font-bold uppercase tracking-wide opacity-75">RMP</span>
              {rating?.rating !== null && rating?.rating !== undefined
                ? `${rating.rating.toFixed(1)}/5`
                : lookupState === "loading" ? "…" : lookupState === "failed" ? "Unavailable" : "N/A"}
            </span>
          </span>
        );
      })}
    </>
  );
}
