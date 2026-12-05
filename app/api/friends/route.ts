import { NextResponse } from "next/server";
import { changeFriendship, findFriendByCode, getFriendSnapshot } from "@/lib/friends";
import { FriendServiceError, type FriendAction } from "@/app/friends/friendData";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";

const headers = { "Cache-Control": "private, no-store" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFriendAction(value: string): value is FriendAction {
  return value === "send" ||
    value === "accept" ||
    value === "decline" ||
    value === "cancel" ||
    value === "remove";
}

async function getSignedInUserId(request: Request): Promise<string | null> {
  const session = await verifySessionToken(getSessionToken(request));
  return session?.userId ?? null;
}

function errorResponse(error: unknown, fallback: string) {
  if (error instanceof FriendServiceError) {
    const status = {
      invalid_code: 400,
      self: 400,
      not_found: 404,
      conflict: 409,
      unavailable: 503,
    }[error.code];
    return NextResponse.json({ error: error.message, code: error.code }, { status, headers });
  }

  console.error(fallback, error);
  return NextResponse.json(
    { error: "Friends are temporarily unavailable. Please try again.", code: "unavailable" },
    { status: 500, headers }
  );
}

export async function GET(request: Request) {
  try {
    const userId = await getSignedInUserId(request);
    if (!userId) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    }
    return NextResponse.json(await getFriendSnapshot(userId), { headers });
  } catch (error) {
    return errorResponse(error, "Unable to load friend list:");
  }
}

export async function POST(request: Request) {
  try {
    const userId = await getSignedInUserId(request);
    if (!userId) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    }

    const text = await request.text();
    if (text.length > 2000) {
      return NextResponse.json({ error: "Friends request is too large." }, { status: 413, headers });
    }

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
    }

    if (!isRecord(body) || typeof body.action !== "string") {
      return NextResponse.json({ error: "A friends action is required." }, { status: 400, headers });
    }

    if (body.action === "find") {
      if (typeof body.code !== "string") {
        return NextResponse.json({ error: "Enter a valid friend code.", code: "invalid_code" }, { status: 400, headers });
      }
      return NextResponse.json(await findFriendByCode(userId, body.code), { headers });
    }

    if (!isFriendAction(body.action) || typeof body.userId !== "string") {
      return NextResponse.json({ error: "Friends action is invalid." }, { status: 400, headers });
    }

    return NextResponse.json(
      await changeFriendship(userId, body.userId, body.action),
      { headers }
    );
  } catch (error) {
    return errorResponse(error, "Unable to update friend list:");
  }
}
