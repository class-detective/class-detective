
import { NextResponse } from "next/server";

import { retrieveCourseSections } from "@/lib/retrieveCourseSections";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);

    const termCode = searchParams.get("termCode") || "202730";
    const subjectCode = searchParams.get("subjectCode") || "ICS";
    const campusCode = searchParams.get("campusCode") || "MAN";

    const courses = await retrieveCourseSections({ termCode, subjectCode, campusCode });
    return NextResponse.json(courses);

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
