import type { EligibilityResult } from "@/lib/eligibilityService";

export default function EligibilityExplanation({ result }: { result: EligibilityResult }) {
  if (result.status === "unchecked" || result.messages.length === 0) return null;

  const messages = [...new Set(result.messages)];

  return (
    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-[#3d5f53] break-words">
      {messages.map((message) => <li key={message}>{message}</li>)}
    </ul>
  );
}
