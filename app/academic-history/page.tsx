import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/sessions";
import AcademicHistoryContent from "./AcademicHistoryContent";

export const metadata: Metadata = {
  title: "Academic History | Class Detective",
  description: "Review your saved academic history in Class Detective.",
};

export default function AcademicHistoryPage() {
  return (
    <Suspense fallback={<main className="flex w-full flex-1 items-center justify-center bg-[#f0f6f1] px-6 py-24 text-[#516f62]"><p role="status">Loading your academic history...</p></main>}>
      <AuthenticatedAcademicHistory />
    </Suspense>
  );
}

async function AuthenticatedAcademicHistory() {
  const token = (await cookies()).get("class_detective_session")?.value ?? null;
  const session = await verifySessionToken(token);

  if (!session) redirect("/login");

  return <AcademicHistoryContent />;
}
