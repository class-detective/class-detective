import { NextResponse } from "next/server";
import { getAccountProfile } from "@/lib/accounts";
import { getCoursePlan, saveCoursePlan } from "@/lib/coursePlans";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";
import { isSemesterPlanList, MAX_PLAN_BODY_LENGTH } from "@/app/planner/planValidation";

const headers = { "Cache-Control": "private, no-store" };

async function getSignedInUser(request: Request) {
  const session = await verifySessionToken(getSessionToken(request));
  if (!session) return null;

  const account = await getAccountProfile(session.email);
  if (!account || account.id !== session.userId) return null;

  return account;
}

export async function GET(request: Request) {
  try {
    const account = await getSignedInUser(request);
    if (!account) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    }

    return NextResponse.json(
      { semesters: await getCoursePlan(account.id) },
      { headers }
    );
  } catch (error) {
    console.error("Unable to read course plan:", error);
    return NextResponse.json(
      { error: "Unable to load your course plan. Please try again." },
      { status: 500, headers }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const account = await getSignedInUser(request);
    if (!account) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    }

    const body = await request.text();
    if (body.length > MAX_PLAN_BODY_LENGTH) {
      return NextResponse.json({ error: "Course plan is too large." }, { status: 413, headers });
    }

    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      return NextResponse.json({ error: "Course plan data is not valid JSON." }, { status: 400, headers });
    }

    if (
      typeof value !== "object" ||
      value === null ||
      !("semesters" in value) ||
      !isSemesterPlanList(value.semesters)
    ) {
      return NextResponse.json({ error: "Course plan data has an invalid format." }, { status: 400, headers });
    }

    await saveCoursePlan(account.id, value.semesters);
    return NextResponse.json({ saved: true }, { headers });
  } catch (error) {
    console.error("Unable to save course plan:", error);
    return NextResponse.json(
      { error: "Unable to save your course plan. Please try again." },
      { status: 500, headers }
    );
  }
}
