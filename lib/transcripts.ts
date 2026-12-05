import type { Prisma } from "@/lib/generated/prisma/client";
import type { Transcript } from "../scripts/transcript-converter.mjs";
import { cleanFileName, isTranscript, isTranscriptSource, type SavedTranscript, type TranscriptSource } from "./transcriptValidation";
import { getPrismaClient } from "./prisma";

/** The transcript saved to a student's profile, or null if they haven't saved one. */
export async function getSavedTranscript(userId: string): Promise<SavedTranscript | null> {
  const record = await getPrismaClient().transcript.findUnique({
    where: { userId },
    select: { sourceType: true, fileName: true, data: true, updatedAt: true },
  });

  if (!record) return null;
  if (!isTranscriptSource(record.sourceType) || !isTranscript(record.data)) {
    throw new Error("Stored transcript has an invalid format.");
  }

  return {
    sourceType: record.sourceType,
    fileName: record.fileName,
    savedAt: record.updatedAt.toISOString(),
    transcript: record.data,
  };
}

/** Saves a converted transcript to a student's profile, replacing any earlier one. */
export async function saveTranscript(
  userId: string,
  upload: { sourceType: TranscriptSource; fileName: string; transcript: Transcript }
): Promise<SavedTranscript> {
  const fields = {
    sourceType: upload.sourceType,
    fileName: cleanFileName(upload.fileName),
    data: upload.transcript as Prisma.InputJsonValue,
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
    transcript: upload.transcript,
  };
}

/** Removes a student's saved transcript. Returns false if there was none. */
export async function deleteTranscript(userId: string): Promise<boolean> {
  const { count } = await getPrismaClient().transcript.deleteMany({ where: { userId } });
  return count > 0;
}
