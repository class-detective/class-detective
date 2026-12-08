import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/sessions";
import { getFriendPlanSnapshot } from "@/lib/friendPlans";
import FriendContent from "./FriendContent";
import { getFriendPreview } from "./previewData";
import { friendIdFromRouteKey, friendRouteKey } from "./friendPlanService";

export const metadata: Metadata = { title: "Friend | Class Detective", description: "Compare semester plans with a friend." };

type Props = { params: Promise<{ id: string }> };

export default function FriendPage({ params }: Props) {
  return <Suspense fallback={<main className="flex w-full flex-1 items-center justify-center bg-[#f0f6f1] px-6 py-24 text-[#516f62]"><p role="status">Loading friend...</p></main>}><AuthenticatedFriend params={params} /></Suspense>;
}

async function AuthenticatedFriend({ params }: Props) {
  const token = (await cookies()).get("class_detective_session")?.value ?? null;
  const session = await verifySessionToken(token);
  if (!session) redirect("/login");
  const { id } = await params;
  const friendId = friendIdFromRouteKey(id);
  const isDatabaseId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(friendId);
  const snapshot = isDatabaseId
    ? await getFriendPlanSnapshot(String(session.userId), friendId)
    : process.env.NODE_ENV === "development"
      ? getFriendPreview(id)
      : null;
  if (!snapshot) notFound();
  const slug = friendRouteKey(snapshot.profile);
  if (id !== slug) redirect(`/friends/${encodeURIComponent(slug)}`);
  return <FriendContent key={snapshot.profile.id} initialSnapshot={snapshot} />;
}
