import { academicStatus, academicStatuses } from "../lib/academicGrades";
import type { TranscriptCourse } from "../scripts/transcript-converter.mjs";

export default function AcademicStatusBadge({ course }: { course: Pick<TranscriptCourse, "grade" | "status"> }) {
  const { label, color } = academicStatuses[academicStatus(course)];
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${color}`}>{label}</span>;
}
