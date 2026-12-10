import { NextResponse } from "next/server";
import { getPrismaClient } from "@/lib/prisma";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    const session = await verifySessionToken(getSessionToken(request));
    if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
    const count = await getPrismaClient().friendship.count({ where: { recipientId: session.userId, status: "PENDING" } });
    return NextResponse.json({ count }, { headers });
  } catch {
    return NextResponse.json({ error: "Unable to load friend request count." }, { status: 503, headers });
  }
}
