import { NextResponse } from "next/server";
import { isSubjectCode, isTermCode } from "@/lib/courseCatalog";
import { getEligibilitySharing, getSharedEligibility, setEligibilitySharing } from "@/lib/friendEligibility";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";

const headers = { "Cache-Control": "private, no-store" };
const notFound = () => NextResponse.json({ error: "This friend could not be found." }, { status: 404, headers });

async function getSignedInUserId(request: Request): Promise<string | null> {
  const session = await verifySessionToken(getSessionToken(request));
  return session?.userId ?? null;
}

/**
 * Without a term: { sharing, friendSharing }.
 * With ?termCode=202730&subjectCode=ICS: the courses both friends are eligible for (see lib/friendEligibility.ts).
 */
export async function GET(request: Request, { params }: { params: Promise<{ friendId: string }> }) {
  try {
    const viewerId = await getSignedInUserId(request);
    if (!viewerId) return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    const { friendId } = await params;
    const { searchParams } = new URL(request.url);
    const termCode = searchParams.get("termCode");
    const subjectCode = searchParams.get("subjectCode")?.trim().toUpperCase() ?? null;

    if (!termCode && !subjectCode) {
      const sharing = await getEligibilitySharing(viewerId, friendId);
      return sharing ? NextResponse.json(sharing, { headers }) : notFound();
    }
    if (!termCode || !isTermCode(termCode) || !subjectCode || !isSubjectCode(subjectCode)) {
      return NextResponse.json({ error: "Choose a valid term and subject." }, { status: 400, headers });
    }

    let result;
    try {
      result = await getSharedEligibility(viewerId, friendId, termCode, subjectCode);
    } catch (error) {
      if (error instanceof Error && /failed with status|fetch failed|ENOENT/.test(error.message)) {
        console.error("Unable to load course data for shared eligibility:", error);
        return NextResponse.json({ error: "Course information for that term is unavailable right now. Please try again later." }, { status: 502, headers });
      }
      throw error;
    }
    return result ? NextResponse.json(result, { headers }) : notFound();
  } catch (error) {
    console.error("Unable to load shared eligibility:", error);
    return NextResponse.json({ error: "Unable to load shared eligibility. Please try again." }, { status: 500, headers });
  }
}

/** Body: { share: boolean }. Turns the signed-in student's eligibility sharing with this friend on or off. */
export async function POST(request: Request, { params }: { params: Promise<{ friendId: string }> }) {
  try {
    const viewerId = await getSignedInUserId(request);
    if (!viewerId) return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    const text = await request.text();
    if (text.length > 200) return NextResponse.json({ error: "Request is too large." }, { status: 413, headers });

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
    }
    if (typeof body !== "object" || body === null || !("share" in body) || typeof body.share !== "boolean") {
      return NextResponse.json({ error: "Request must include share: true or false." }, { status: 400, headers });
    }

    const { friendId } = await params;
    const sharing = await setEligibilitySharing(viewerId, friendId, body.share);
    return sharing ? NextResponse.json(sharing, { headers }) : notFound();
  } catch (error) {
    console.error("Unable to update eligibility sharing:", error);
    return NextResponse.json({ error: "Unable to update eligibility sharing. Please try again." }, { status: 500, headers });
  }
}
