
import { connection, NextResponse } from "next/server";

import { getCachedCourseSections } from "@/lib/cachedCourseSections";
import { isCourseQuery } from "@/lib/courseQuery";
import { snapshotHeaders } from "@/lib/courseSnapshot";

export async function GET(request: Request) {
  // Course lists depend on the query string and live UH data, so this route
  // always runs per request. Stopping prerendering here, outside the try
  // block, keeps the build's prerender interruption from being caught and
  // logged as a course retrieval error (#111).
  await connection();
  const { searchParams } = new URL(request.url);

  try {
    const termCode = searchParams.get("termCode") || "202730";
    const subjectCode = searchParams.get("subjectCode") || "ICS";
    const campusCode = searchParams.get("campusCode") || "MAN";

    const query = { termCode, subjectCode, campusCode };
    if (!isCourseQuery(query)) return NextResponse.json({ error: "Invalid course query." }, { status: 400 });
    const result = await getCachedCourseSections(query);
    return NextResponse.json(result.data, { headers: snapshotHeaders(result) });

  } catch (error) {
    console.error("UH course retrieval error:", error);

    return NextResponse.json(
      {
        error: "Unable to retrieve course information.",
        details:
          error instanceof Error
            ? error.message
            : "Unknown error",
      },
      { status: 500 }
    );
  }
}
