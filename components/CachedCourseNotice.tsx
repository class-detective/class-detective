export default function CachedCourseNotice({ cachedAt, subjectList = false, className = "" }: { cachedAt: string; subjectList?: boolean; className?: string }) {
  const date = new Date(cachedAt);
  const label = Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Pacific/Honolulu",
  }).format(date) + " HST" : "Unknown";
  return (
    <p role="status" className={`rounded-xl border border-[#e5d8ae] bg-[#fff8e6] px-4 py-3 text-sm text-[#805500] ${className}`}>
      {subjectList ? "Live department information is unavailable. Showing a saved department list." : "Live UH course data is unavailable. Showing cached course information. Offerings, prerequisites, credits and schedules may have changed. Verify details with UH before registering."}
      {" "}<span className="font-semibold">Last updated: <time dateTime={cachedAt}>{label}</time>.</span>
      {!subjectList && " Live seat availability is unknown."}
    </p>
  );
}
