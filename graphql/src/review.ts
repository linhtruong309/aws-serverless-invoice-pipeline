/**
 * Review rules: what a human may do with a flagged invoice. Pure functions, no AWS, so every
 * rule is unit-tested on its own (test/review.test.ts).
 *
 * - Only NEEDS_REVIEW invoices can be reviewed. PARSED ones are already trusted and FAILED
 *   ones hold no data to check.
 * - Approving as-is is allowed only when the numbers already reconcile. A reviewer cannot
 *   wave through an invoice whose totals do not add up.
 * - A correction must pass the same validate() as the parser Lambda, so after review the
 *   invoice is exactly as trustworthy as a clean automatic parse.
 * - Every decision is recorded with what changed and which issues it resolved.
 */
import type { FieldChange, InvoiceData, InvoiceRecord, LineItem, ReviewEvent } from "./types.js";
import { inputProblems, validate } from "./validation.js";

export const MAX_NOTE_LENGTH = 500;

export type ReviewErrorCode = "NOT_FOUND" | "NOT_REVIEWABLE" | "INVALID_REVIEW" | "CONFLICT";

export class ReviewError extends Error {
  constructor(
    message: string,
    readonly code: ReviewErrorCode,
    readonly issues: string[] = [],
  ) {
    super(message);
    this.name = "ReviewError";
  }
}

/** What the repository writes when a review is accepted. */
export interface ReviewUpdate {
  data: InvoiceData;
  event: ReviewEvent;
}

/** The reviewable fields of a stored item, with the parser's defaults filled in. */
export function dataOf(record: InvoiceRecord): InvoiceData {
  return {
    invoice_no: record.invoice_no ?? null,
    date: record.date ?? null,
    line_items: (record.line_items ?? []).map((item) => ({ ...item, vat_rate: item.vat_rate ?? null })),
    subtotal: record.subtotal ?? null,
    discount: record.discount ?? 0,
    vat_by_rate: { ...(record.vat_by_rate ?? {}) },
    grand_total: record.grand_total ?? null,
  };
}

function cleanNote(note: string | null | undefined): string | null {
  const trimmed = note?.trim() ?? "";
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw new ReviewError(`Note is longer than ${MAX_NOTE_LENGTH} characters.`, "INVALID_REVIEW");
  }
  return trimmed || null;
}

function assertReviewable(record: InvoiceRecord): void {
  if (record.status !== "NEEDS_REVIEW") {
    throw new ReviewError(
      `Invoice ${record.source_key} is ${record.status}; only NEEDS_REVIEW invoices can be reviewed.`,
      "NOT_REVIEWABLE",
    );
  }
}

/** Approve the invoice exactly as the parser (or the LLM fallback) read it. */
export function planApproval(record: InvoiceRecord, note: string | null | undefined, now: Date): ReviewUpdate {
  assertReviewable(record);
  const data = dataOf(record);
  const issues = validate(data);
  if (issues.length > 0) {
    throw new ReviewError("The numbers do not add up yet. Correct the invoice instead of approving it.", "INVALID_REVIEW", issues);
  }
  return {
    data,
    event: { action: "APPROVED", at: now.toISOString(), note: cleanNote(note), issues_before: record.issues ?? [], changes: [] },
  };
}

/** Replace the extracted fields with the reviewer's corrected values and accept the invoice. */
export function planCorrection(
  record: InvoiceRecord,
  corrected: InvoiceData,
  note: string | null | undefined,
  now: Date,
): ReviewUpdate {
  assertReviewable(record);
  const data: InvoiceData = {
    ...corrected,
    invoice_no: corrected.invoice_no?.trim() || null,
    date: corrected.date?.trim() || null,
    line_items: corrected.line_items.map((item) => ({ ...item, desc: item.desc.trim() })),
  };

  const problems = inputProblems(data);
  if (problems.length > 0) throw new ReviewError("Some values are not valid.", "INVALID_REVIEW", problems);

  const issues = validate(data);
  if (issues.length > 0) {
    throw new ReviewError("The corrected invoice still does not add up.", "INVALID_REVIEW", issues);
  }

  const changes = diff(dataOf(record), data);
  if (changes.length === 0) {
    throw new ReviewError("Nothing was changed. Use approve to accept the invoice as it is.", "INVALID_REVIEW");
  }
  return {
    data,
    event: { action: "CORRECTED", at: now.toISOString(), note: cleanNote(note), issues_before: record.issues ?? [], changes },
  };
}

const show = (value: string | number | null | undefined): string | null =>
  value === null || value === undefined ? null : String(value);

const describeLine = (item: LineItem): string =>
  `${item.desc} | ${item.qty} x ${item.unit_price} = ${item.amount}` + (item.vat_rate === null ? "" : ` | VAT ${item.vat_rate}%`);

/** Field-by-field list of what the reviewer changed, for the audit trail. */
export function diff(before: InvoiceData, after: InvoiceData): FieldChange[] {
  const changes: FieldChange[] = [];
  const compare = (field: string, a: string | number | null | undefined, b: string | number | null | undefined) => {
    if (show(a) !== show(b)) changes.push({ field, before: show(a), after: show(b) });
  };

  compare("invoice number", before.invoice_no, after.invoice_no);
  compare("date", before.date, after.date);

  const lines = Math.max(before.line_items.length, after.line_items.length);
  for (let i = 0; i < lines; i++) {
    const a = before.line_items[i];
    const b = after.line_items[i];
    const n = i + 1;
    if (a && b) {
      compare(`line ${n} description`, a.desc, b.desc);
      compare(`line ${n} qty`, a.qty, b.qty);
      compare(`line ${n} unit price`, a.unit_price, b.unit_price);
      compare(`line ${n} amount`, a.amount, b.amount);
      compare(`line ${n} VAT rate`, a.vat_rate, b.vat_rate);
    } else {
      changes.push({ field: `line ${n}`, before: a ? describeLine(a) : null, after: b ? describeLine(b) : null });
    }
  }

  compare("subtotal", before.subtotal, after.subtotal);
  compare("discount", before.discount, after.discount);
  const rates = [...new Set([...Object.keys(before.vat_by_rate), ...Object.keys(after.vat_by_rate)])].sort(
    (x, y) => Number(x) - Number(y),
  );
  for (const rate of rates) compare(`VAT ${rate}%`, before.vat_by_rate[rate], after.vat_by_rate[rate]);
  compare("grand total", before.grand_total, after.grand_total);
  return changes;
}
