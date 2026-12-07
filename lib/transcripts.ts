import type { Prisma } from "@/lib/generated/prisma/client";
import { isAcademicTranscript, isTranscriptSource, toAcademicTranscript, transcriptFileName, type AcademicTranscript, type SavedTranscript, type TranscriptSource } from "./transcriptValidation";
import { getPrismaClient } from "./prisma";

/** The transcript saved to a student's profile, or null if they haven't saved one. */
export async function getSavedTranscript(userId: string): Promise<SavedTranscript | null> {
  const record = await getPrismaClient().transcript.findUnique({
    where: { userId },
    select: { sourceType: true, data: true, updatedAt: true },
  });

  if (!record) return null;
  if (!isTranscriptSource(record.sourceType) || !isAcademicTranscript(record.data)) {
    throw new Error("Stored transcript has an invalid format.");
  }

  return {
    sourceType: record.sourceType,
    fileName: transcriptFileName(record.sourceType),
    savedAt: record.updatedAt.toISOString(),
    transcript: toAcademicTranscript(record.data),
  };
}

/** Saves a converted transcript to a student's profile, replacing any earlier one. */
export async function saveTranscript(
  userId: string,
  upload: { sourceType: TranscriptSource; transcript: AcademicTranscript }
): Promise<SavedTranscript> {
  const transcript = toAcademicTranscript(upload.transcript);
  const fields = {
    sourceType: upload.sourceType,
    fileName: transcriptFileName(upload.sourceType),
    data: transcript as Prisma.InputJsonValue,
  };
  const record = await getPrismaClient().transcript.upsert({
    where: { userId },
    create: { userId, ...fields },
    update: fields,
    select: { updatedAt: true },
  });

  return {
    sourceType: fields.sourceType,
    fileName: fields.fileName,
    savedAt: record.updatedAt.toISOString(),
    transcript,
  };
}

/** Removes a student's saved transcript. Returns false if there was none. */
export async function deleteTranscript(userId: string): Promise<boolean> {
  const { count } = await getPrismaClient().transcript.deleteMany({ where: { userId } });
  return count > 0;
}
