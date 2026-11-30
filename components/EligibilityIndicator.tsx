import type { EligibilityResult, EligibilityStatus } from "@/lib/eligibilityService";

const appearances = {
  unchecked: { label: "Not checked", color: "text-[#65746c]", symbol: "?" },
  completed: { label: "Completed", color: "text-[#46677c]", symbol: "✓" },
  eligible: { label: "Eligible", color: "text-[#236a3c]", symbol: "✓" },
  ineligible: { label: "Ineligible", color: "text-[#a33d3d]", symbol: "×" },
  projected: { label: "Expected to be eligible", color: "text-[#80590d]", symbol: "~" },
  review_required: { label: "Review required", color: "text-[#80590d]", symbol: "!" },
  approval_required: { label: "Approval required", color: "text-[#80590d]", symbol: "!" },
} satisfies Record<EligibilityStatus, { label: string; color: string; symbol: string }>;

export default function EligibilityIndicator({ result }: { result?: EligibilityResult }) {
  const appearance = appearances[result?.status ?? "unchecked"];
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${appearance.color}`} title={`Eligibility: ${appearance.label}`}>
      <span aria-hidden="true" className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-current text-[10px] leading-none">{appearance.symbol}</span>
      <span><span className="sr-only">Eligibility: </span>{appearance.label}</span>
    </span>
  );
}
