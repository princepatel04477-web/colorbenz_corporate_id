import React from "react";

export type SemanticStatus =
  | "active"
  | "inactive"
  | "pending"
  | "invited"
  | "accepted"
  | "submitted"
  | "in_review"
  | "needs_correction"
  | "action_required"
  | "ready"
  | "approved"
  | "revoked"
  | "expired"
  | "draft";

const STATUS_STYLES: Record<
  string,
  { bg: string; border: string; text: string; dot: string; label: string }
> = {
  ready: {
    bg: "bg-[#DCFCE7]",
    border: "border-[#22C55E]/40",
    text: "text-[#166534]",
    dot: "bg-[#166534]",
    label: "Ready",
  },
  approved: {
    bg: "bg-[#DCFCE7]",
    border: "border-[#22C55E]/40",
    text: "text-[#166534]",
    dot: "bg-[#166534]",
    label: "Approved",
  },
  active: {
    bg: "bg-[#DCFCE7]",
    border: "border-[#22C55E]/40",
    text: "text-[#166534]",
    dot: "bg-[#166534]",
    label: "Active",
  },
  accepted: {
    bg: "bg-[#DCFCE7]",
    border: "border-[#22C55E]/40",
    text: "text-[#166534]",
    dot: "bg-[#166534]",
    label: "Accepted",
  },
  in_review: {
    bg: "bg-[#FEF3C7]",
    border: "border-[#F59E0B]/40",
    text: "text-[#92400E]",
    dot: "bg-[#92400E]",
    label: "In review",
  },
  submitted: {
    bg: "bg-[#FEF3C7]",
    border: "border-[#F59E0B]/40",
    text: "text-[#92400E]",
    dot: "bg-[#92400E]",
    label: "Waiting for template",
  },
  pending: {
    bg: "bg-[#FEF3C7]",
    border: "border-[#F59E0B]/40",
    text: "text-[#92400E]",
    dot: "bg-[#92400E]",
    label: "Pending",
  },
  needs_correction: {
    bg: "bg-[#FEE2E2]",
    border: "border-[#EF4444]/40",
    text: "text-[#991B1B]",
    dot: "bg-[#991B1B]",
    label: "Needs correction",
  },
  action_required: {
    bg: "bg-[#FEE2E2]",
    border: "border-[#EF4444]/40",
    text: "text-[#991B1B]",
    dot: "bg-[#991B1B]",
    label: "Action required",
  },
  revoked: {
    bg: "bg-[#FEE2E2]",
    border: "border-[#EF4444]/40",
    text: "text-[#991B1B]",
    dot: "bg-[#991B1B]",
    label: "Revoked",
  },
  expired: {
    bg: "bg-[#ECEEEB]",
    border: "border-[#D8DED7]",
    text: "text-[#545C56]",
    dot: "bg-[#545C56]",
    label: "Expired",
  },
  inactive: {
    bg: "bg-[#ECEEEB]",
    border: "border-[#D8DED7]",
    text: "text-[#545C56]",
    dot: "bg-[#545C56]",
    label: "Inactive",
  },
  invited: {
    bg: "bg-[#ECEEEB]",
    border: "border-[#D8DED7]",
    text: "text-[#545C56]",
    dot: "bg-[#545C56]",
    label: "Invited",
  },
  draft: {
    bg: "bg-[#ECEEEB]",
    border: "border-[#D8DED7]",
    text: "text-[#545C56]",
    dot: "bg-[#545C56]",
    label: "Draft",
  },
};

export function StatusBadge({
  status,
  label,
}: {
  status: SemanticStatus | string;
  label?: string;
}) {
  const style = STATUS_STYLES[status] ?? {
    bg: "bg-[#ECEEEB]",
    border: "border-[#D8DED7]",
    text: "text-[#545C56]",
    dot: "bg-[#545C56]",
    label: status,
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium leading-5 ${style.bg} ${style.border} ${style.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      <span>{label ?? style.label}</span>
    </span>
  );
}
