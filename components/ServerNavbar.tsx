import { cookies } from "next/headers";
import { getAccountProfile } from "@/lib/accounts";
import { verifySessionToken } from "@/lib/sessions";
import Navbar, { type AuthState } from "@/components/Navbar";

export default async function ServerNavbar() {
  const token = (await cookies()).get("class_detective_session")?.value ?? null;
  let initialAuthState: AuthState = { status: "signedOut" };

  if (token) {
    try {
      const session = await verifySessionToken(token);
      if (session) {
        const account = await getAccountProfile(session.email);
        if (account && account.id === session.userId) {
          initialAuthState = { status: "signedIn" };
        }
      }
    } catch (error) {
      console.error("Unable to initialize navbar session:", error);
      initialAuthState = { status: "error" };
    }
  }

  return <Navbar initialAuthState={initialAuthState} />;
}
