import type { TranscriptCourse } from "../scripts/transcript-converter.mjs";

export type TranscriptSource = "pdf" | "csv";

export type AcademicTranscript = {
  schemaVersion: "1.0";
  courses: TranscriptCourse[];
};

export type SavedTranscript = {
  sourceType: TranscriptSource;
  fileName: string;
  savedAt: string;
  transcript: AcademicTranscript;
};

export const MAX_TRANSCRIPT_COURSES = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown, maxLength: number, allowEmpty = true): value is string {
  return typeof value === "string" && value.length <= maxLength && (allowEmpty || value.trim() !== "");
}

export function isTranscriptSource(value: unknown): value is TranscriptSource {
  return value === "pdf" || value === "csv";
}

function isTranscriptCourse(value: unknown): value is TranscriptCourse {
  if (!isRecord(value)) return false;
  return (
    isText(value.term, 40, false) &&
    isText(value.subject, 10, false) &&
    isText(value.courseNumber, 10, false) &&
    isText(value.title, 300) &&
    isText(value.level, 40) &&
    typeof value.credits === "number" &&
    Number.isFinite(value.credits) &&
    value.credits >= 0 &&
    value.credits <= 99 &&
    (value.grade === null || isText(value.grade, 10)) &&
    (value.status === "completed" || value.status === "in_progress")
  );
}

export function isAcademicTranscript(value: unknown): value is AcademicTranscript {
  if (!isRecord(value) || value.schemaVersion !== "1.0") return false;
  const { courses } = value;
  return (
    Array.isArray(courses) &&
    courses.length > 0 &&
    courses.length <= MAX_TRANSCRIPT_COURSES &&
    courses.every(isTranscriptCourse)
  );
}

export function toAcademicTranscript(transcript: AcademicTranscript): AcademicTranscript {
  return {
    schemaVersion: transcript.schemaVersion,
    courses: transcript.courses.map(({ term, subject, courseNumber, title, level, credits, grade, status }) => ({
      term, subject, courseNumber, title, level, credits, grade, status,
    })),
  };
}

export function transcriptFileName(sourceType: TranscriptSource): string {
  return `transcript.${sourceType}`;
}
