
import { NextRequest, NextResponse } from "next/server";

const UH_API_URL = "https://www.sis.hawaii.edu:9350/crseavail/api/crosslist";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const termCode = searchParams.get("termCode");
    const campusCode = searchParams.get("campusCode") || "MAN";

    if (!termCode) {
      return NextResponse.json(
        { error: "Missing termCode parameter" },
        { status: 400 }
      );
    }

    const params = new URLSearchParams({
      termCode,
    });

    const response = await fetch(
      `${UH_API_URL}?${params.toString()}`,
      {
        headers: {
          Accept: "*/*",
          Referer: `https://www.sis.hawaii.edu:9350/crseavail/${termCode}/${campusCode}`,
          "X-Recaptcha-Token": "undefined",
        },
        cache: "no-store",
      }
    );

    if (!response.ok) {
      throw new Error(
        `UH API request failed: ${response.status}`
      );
    }

    const data = await response.json();

    // Only include courses belonging to the selected campus
    const subjectCodes = Array.from(
      new Set(
        data
          .filter(
            (course: { ssbsectCampCode?: string }) =>
              course.ssbsectCampCode === campusCode
          )
          .map(
            (course: { ssbsectSubjCode?: string }) =>
              course.ssbsectSubjCode
          )
          .filter(
            (subjectCode: string | undefined): subjectCode is string =>
              Boolean(subjectCode)
          )
      )
    ).sort();

    return NextResponse.json(subjectCodes);
  } catch (error) {
    console.error("Error fetching subjects:", error);

    return NextResponse.json(
      { error: "Failed to fetch subjects" },
      { status: 500 }
    );
  }
}
