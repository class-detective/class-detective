import { NextResponse } from "next/server";
import { getAccountProfile } from "@/lib/accounts";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";
import { getEligibilityHistory } from "@/lib/eligibilityHistory";

export async function GET(request: Request) {
  const token = getSessionToken(request);
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const session = await verifySessionToken(token);
    if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    const account = await getAccountProfile(session.email);
    if (!account || account.id !== session.userId) return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    return NextResponse.json(await getEligibilityHistory(account.id), { headers });
  } catch {
    return NextResponse.json({ error: "Unable to retrieve academic history." }, { status: 500, headers });
  }
}
