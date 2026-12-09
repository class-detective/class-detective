import { NextRequest, NextResponse } from "next/server";
import { getCachedSubjects } from "@/lib/cachedSubjects";
import { isCatalogLocation } from "@/lib/courseQuery";
import { snapshotHeaders } from "@/lib/courseSnapshot";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const termCode = searchParams.get("termCode");
    const campusCode = searchParams.get("campusCode") || "MAN";
    if (!termCode || !isCatalogLocation(termCode, campusCode)) {
      return NextResponse.json({ error: "Invalid term or campus." }, { status: 400 });
    }
    const result = await getCachedSubjects(termCode, campusCode);
    return NextResponse.json(result.data, { headers: snapshotHeaders(result) });
  } catch (error) {
    console.error("Error fetching subjects:", error);
    return NextResponse.json({ error: "Failed to fetch subjects" }, { status: 500 });
  }
}
