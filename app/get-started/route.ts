import { connection } from "next/server";
import { getSessionToken, verifySessionToken } from "@/lib/sessions";

export async function GET(request: Request) {
  await connection();
  let destination = "/signup";

  try {
    const session = await verifySessionToken(getSessionToken(request));
    if (session) destination = "/dashboard";
  } catch (error) {
    console.error("Unable to verify session for Get started:", error);
    destination = "/login";
  }

  return new Response(null, {
    status: 303,
    headers: {
      Location: destination,
      "Cache-Control": "private, no-store",
    },
  });
}
