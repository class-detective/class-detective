import { connection, NextResponse } from "next/server";
import { isSubjectCode, isTermCode } from "@/lib/courseCatalog";
import { parseCourseKey } from "@/lib/courseInfo";
import { getCourseEligibilityFriends, getCoursePlanFriends } from "@/lib/courseFriends";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  await connection();
  try {
    const session = await verifySessionToken(getSessionToken(request));
    if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    const params = new URL(request.url).searchParams;
    const termCode = params.get("termCode") ?? "";
    const course = parseCourseKey(params.get("courseKey") ?? "");
    const mode = params.get("mode") ?? "plans";
    if (!course || !isSubjectCode(course.subject) || !isTermCode(termCode) || params.get("campusCode") !== "MAN" || !["plans", "eligibility"].includes(mode)) {
      return NextResponse.json({ error: "Choose a valid Mānoa course and semester." }, { status: 400, headers });
    }
    const result = mode === "eligibility"
      ? await getCourseEligibilityFriends(session.userId, termCode, course.subject, course.courseNumber)
      : await getCoursePlanFriends(session.userId, termCode, course.subject, course.courseNumber);
    return NextResponse.json(result, { headers });
  } catch (error) {
    console.error("Unable to load course friends:", error);
    return NextResponse.json({ error: "Unable to load shared friend information. Please try again." }, { status: 500, headers });
  }
}
