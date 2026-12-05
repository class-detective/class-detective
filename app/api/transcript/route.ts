import { NextResponse } from "next/server";
import { getAccountProfile } from "@/lib/accounts";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";
import { deleteTranscript, getSavedTranscript, saveTranscript } from "@/lib/transcripts";
import { isTranscript, isTranscriptSource, MAX_FILE_NAME_LENGTH } from "@/lib/transcriptValidation";

const headers = { "Cache-Control": "private, no-store" };
const MAX_BODY_LENGTH = 1_000_000;

async function getSignedInUser(request: Request) {
  const session = await verifySessionToken(getSessionToken(request));
  if (!session) return null;

  const account = await getAccountProfile(session.email);
  if (!account || account.id !== session.userId) return null;

  return account;
}

function notSignedIn() {
  return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
}

/** The signed-in student's saved transcript: { transcript: SavedTranscript | null }. */
export async function GET(request: Request) {
  try {
    const account = await getSignedInUser(request);
    if (!account) return notSignedIn();

    return NextResponse.json({ transcript: await getSavedTranscript(account.id) }, { headers });
  } catch (error) {
    console.error("Unable to read saved transcript:", error);
    return NextResponse.json(
      { error: "Unable to load your saved transcript. Please try again." },
      { status: 500, headers }
    );
  }
}

/** Saves { sourceType: "pdf" | "csv", fileName, transcript } to the student's profile. */
export async function PUT(request: Request) {
  try {
    const account = await getSignedInUser(request);
    if (!account) return notSignedIn();

    const body = await request.text();
    if (body.length > MAX_BODY_LENGTH) {
      return NextResponse.json({ error: "Transcript is too large to save." }, { status: 413, headers });
    }

    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      return NextResponse.json({ error: "Transcript data is not valid JSON." }, { status: 400, headers });
    }

    if (
      typeof value !== "object" ||
      value === null ||
      !("sourceType" in value) ||
      !("fileName" in value) ||
      !("transcript" in value) ||
      !isTranscriptSource(value.sourceType) ||
      typeof value.fileName !== "string" ||
      value.fileName.length > MAX_FILE_NAME_LENGTH * 4 ||
      !isTranscript(value.transcript)
    ) {
      return NextResponse.json({ error: "Transcript data has an invalid format." }, { status: 400, headers });
    }

    const saved = await saveTranscript(account.id, {
      sourceType: value.sourceType,
      fileName: value.fileName,
      transcript: value.transcript,
    });
    return NextResponse.json({ transcript: saved }, { headers });
  } catch (error) {
    console.error("Unable to save transcript:", error);
    return NextResponse.json(
      { error: "Unable to save your transcript. Please try again." },
      { status: 500, headers }
    );
  }
}

/** Removes the student's saved transcript. */
export async function DELETE(request: Request) {
  try {
    const account = await getSignedInUser(request);
    if (!account) return notSignedIn();

    await deleteTranscript(account.id);
    return NextResponse.json({ removed: true }, { headers });
  } catch (error) {
    console.error("Unable to remove saved transcript:", error);
    return NextResponse.json(
      { error: "Unable to remove your saved transcript. Please try again." },
      { status: 500, headers }
    );
  }
}
