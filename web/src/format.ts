const dong = new Intl.NumberFormat("vi-VN");

/** 1250000 -> "1.250.000 ₫" (Vietnamese grouping, as printed on the invoices). */
export function formatMoney(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${dong.format(value)} ₫`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Friendlier labels for the stored status values. */
export const STATUS_LABEL = {
  PARSED: "Trusted",
  NEEDS_REVIEW: "Needs review",
  FAILED: "Unreadable",
} as const;
