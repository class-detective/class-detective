import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/sessions";
import FriendRequestsContent from "./RequestsContent";

export const metadata: Metadata = {
  title: "Friend Requests | Class Detective",
  description: "Review incoming and outgoing friend requests.",
};

export default function FriendRequestsPage() {
  return (
    <Suspense fallback={<main className="flex w-full flex-1 items-center justify-center bg-[#f0f6f1] px-6 py-24 text-[#516f62]"><p role="status">Loading friend requests...</p></main>}>
      <AuthenticatedFriendRequests />
    </Suspense>
  );
}

async function AuthenticatedFriendRequests() {
  const token = (await cookies()).get("class_detective_session")?.value ?? null;
  const session = await verifySessionToken(token);

  if (!session) {
    redirect("/login");
  }

  return <FriendRequestsContent />;
}
