
import { NextResponse } from "next/server";

const UH_SUBJECTS_URL =
  "https://www.sis.hawaii.edu:9350/crseavail/api/subjects";

export async function GET() {
  try {
    const response = await fetch(UH_SUBJECTS_URL, {
      method: "GET",
      cache: "no-store",
      headers: {
        Accept: "*/*",
        Referer: "https://www.sis.hawaii.edu:9350/crseavail/",
        Origin: "https://www.sis.hawaii.edu:9350",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
        "X-Recaptcha-Token": "undefined",
      },
    });

    const responseText = await response.text();

    console.log("UH status:", response.status);
    console.log("UH response:", responseText.slice(0, 2000));

    if (!response.ok) {
      return NextResponse.json(
        {
          error: "UH API request failed",
          status: response.status,
          details: responseText.slice(0, 1000),
        },
        { status: response.status }
      );
    }

    const records: unknown = JSON.parse(responseText);

    if (!Array.isArray(records)) {
      throw new Error("UH returned an unexpected response format");
    }

    const subjectCodes = [
      ...new Set(
        records
          .map((record) => {
            if (
              typeof record === "object" &&
              record !== null &&
              "stvsubjCode" in record
            ) {
              return record.stvsubjCode;
            }

            return null;
          })
          .filter(
            (code): code is string =>
              typeof code === "string" && code.trim().length > 0
          )
      ),
    ].sort();

    return NextResponse.json(subjectCodes);
  } catch (error) {
    console.error("Subject API error:", error);

    return NextResponse.json(
      {
        error: "Failed to fetch subject codes",
        details:
          error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
