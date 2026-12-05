// Shape checks for a converted transcript (see scripts/transcript-converter.mjs).
// Used by the browser before saving and by /api/transcript before storing,
// so it must not import anything server-only.

import type { Transcript, TranscriptCourse } from "../scripts/transcript-converter.mjs";

export type TranscriptSource = "pdf" | "csv";

export type SavedTranscript = {
  sourceType: TranscriptSource;
  fileName: string;
  savedAt: string; // ISO timestamp of the last save
  transcript: Transcript;
};

export const MAX_TRANSCRIPT_COURSES = 500;
export const MAX_FILE_NAME_LENGTH = 255;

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

export function isTranscript(value: unknown): value is Transcript {
  if (!isRecord(value) || value.schemaVersion !== "1.0") return false;
  const { student, institution, courses } = value;
  return (
    isRecord(student) &&
    isText(student.firstName, 100) &&
    isText(student.lastName, 100) &&
    isText(student.studentId, 40) &&
    isText(institution, 200) &&
    Array.isArray(courses) &&
    courses.length > 0 &&
    courses.length <= MAX_TRANSCRIPT_COURSES &&
    courses.every(isTranscriptCourse)
  );
}

/** Keeps only the file's own name (no folders) and caps its length. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_FILE_NAME_LENGTH) || "transcript";
}
