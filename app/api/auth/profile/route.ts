import { NextResponse } from "next/server";
import { getPrismaClient } from "@/lib/prisma";
import { validateProfileUpdate } from "@/lib/profileValidation";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";

const headers = { "Cache-Control": "private, no-store" };

export async function PATCH(request: Request) {
  try {
    const session = await verifySessionToken(getSessionToken(request));
    if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    const text = await request.text();
    if (text.length > 4096) return NextResponse.json({ error: "Profile request is too large." }, { status: 413, headers });
    let body: unknown;
    try { body = JSON.parse(text); } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
    }
    const result = validateProfileUpdate(body);
    if ("error" in result) return NextResponse.json(result, { status: 400, headers });
    const user = await getPrismaClient().user.update({
      where: { id: session.userId },
      data: result.data,
      select: { id: true, email: true, fullName: true, major: true },
    });
    return NextResponse.json({ user }, { headers });
  } catch (error) {
    console.error("Unable to update profile:", error);
    return NextResponse.json({ error: "Unable to update your profile. Please try again." }, { status: 500, headers });
  }
}
