import { NextResponse } from "next/server";
import { getFriendPlanSnapshot, updateFriendPlanShare } from "@/lib/friendPlans";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";
import { isSemester } from "@/app/friends/[id]/friendPlanService";

const headers = { "Cache-Control": "private, no-store" };

async function getSignedInUserId(request: Request): Promise<string | null> {
  const session = await verifySessionToken(getSessionToken(request));
  return session?.userId ?? null;
}

export async function GET(request: Request, { params }: { params: Promise<{ friendId: string }> }) {
  try {
    const viewerId = await getSignedInUserId(request);
    if (!viewerId) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    }

    const { friendId } = await params;
    const snapshot = await getFriendPlanSnapshot(viewerId, friendId);
    if (!snapshot) {
      return NextResponse.json({ error: "This friend could not be found." }, { status: 404, headers });
    }
    return NextResponse.json(snapshot, { headers });
  } catch (error) {
    console.error("Unable to load friend plans:", error);
    return NextResponse.json({ error: "Unable to load friend plans. Please try again." }, { status: 500, headers });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ friendId: string }> }) {
  try {
    const ownerId = await getSignedInUserId(request);
    if (!ownerId) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    }

    const text = await request.text();
    if (text.length > 1000) {
      return NextResponse.json({ error: "Plan sharing request is too large." }, { status: 413, headers });
    }

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
    }
    if (
      typeof body !== "object" ||
      body === null ||
      !("semester" in body) ||
      typeof body.semester !== "string" ||
      !isSemester(body.semester) ||
      !("share" in body) ||
      typeof body.share !== "boolean"
    ) {
      return NextResponse.json({ error: "Plan sharing request is invalid." }, { status: 400, headers });
    }

    const { friendId } = await params;
    const sharingPermissions = await updateFriendPlanShare(ownerId, friendId, body.semester, body.share);
    if (!sharingPermissions) {
      return NextResponse.json({ error: "This friend could not be found." }, { status: 404, headers });
    }
    return NextResponse.json({ sharingPermissions }, { headers });
  } catch (error) {
    if (error instanceof Error && error.message === "This semester plan is no longer available.") {
      return NextResponse.json({ error: error.message }, { status: 409, headers });
    }
    if (error instanceof Error && error.message === "Choose a valid semester.") {
      return NextResponse.json({ error: error.message }, { status: 400, headers });
    }
    console.error("Unable to update friend plan sharing:", error);
    return NextResponse.json({ error: "Unable to update plan sharing. Please try again." }, { status: 500, headers });
  }
}
