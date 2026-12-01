/**
 * TypeScript port of validate() in src/invoice_parser.py.
 *
 * A reviewer's corrections must pass the same checks as the parser Lambda, so this returns
 * exactly the same messages in the same order. test/validation.test.ts runs it against cases
 * generated from the Python function (scripts/export_ts_fixtures.py) to keep the two in step.
 *
 * Imported by both the API (which re-checks every save) and the dashboard (which shows the
 * issues live while the reviewer types), so it has no Node or AWS imports.
 */
import type { InvoiceData } from "./types.js";

/** Python's round(): halves go to the nearest even integer (2.5 -> 2, 3.5 -> 4). */
export function roundHalfEven(x: number): number {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** How Python's f-strings print the values that appear in issue messages. */
function show(value: number | null | undefined): string {
  return value === null || value === undefined ? "None" : String(value);
}

/** Cross-check the numbers. Any message returned means "needs human review". */
export function validate(inv: InvoiceData): string[] {
  const issues: string[] = [];
  const items = inv.line_items;

  if (!inv.invoice_no) issues.push("missing invoice number");
  if (!inv.date) issues.push("missing date");
  if (items.length === 0) issues.push("no line items found");
  if (inv.subtotal === null) issues.push("missing subtotal");
  if (inv.grand_total === null) issues.push("missing grand total");

  items.forEach((item, i) => {
    if (item.qty * item.unit_price !== item.amount) {
      issues.push(`line ${i + 1}: qty x unit price does not equal amount`);
    }
  });

  if (items.length > 0 && inv.subtotal !== null) {
    const lineSum = items.reduce((sum, item) => sum + item.amount, 0);
    if (lineSum !== inv.subtotal) {
      issues.push(`sum of lines ${lineSum} != subtotal ${inv.subtotal}`);
    }
  }

  if (inv.subtotal !== null && inv.grand_total !== null) {
    const vatSum = Object.values(inv.vat_by_rate).reduce((sum, v) => sum + v, 0);
    const expected = inv.subtotal - inv.discount + vatSum;
    if (expected !== inv.grand_total) {
      issues.push(`subtotal - discount + VAT = ${expected} != grand total ${inv.grand_total}`);
    }
  }

  // Per-rate VAT check (allow 1 VND of rounding per line).
  // A Map keeps the order rates first appear in; a plain object would sort "8" before "10".
  const baseByRate = new Map<string, number>();
  for (const item of items) {
    if (item.vat_rate !== null) {
      const key = String(item.vat_rate);
      baseByRate.set(key, (baseByRate.get(key) ?? 0) + item.amount);
    }
  }
  if (baseByRate.size > 0 && inv.subtotal) {
    const factor = (inv.subtotal - inv.discount) / inv.subtotal;
    for (const [rate, base] of baseByRate) {
      const expectedVat = roundHalfEven((base * factor * Number(rate)) / 100);
      const got = inv.vat_by_rate[rate];
      if (got === undefined || Math.abs(got - expectedVat) > items.length) {
        issues.push(`VAT ${rate}%: expected about ${expectedVat}, found ${show(got)}`);
      }
    }
  }
  return issues;
}

/**
 * Checks that only make sense for data typed by a person (the parser can never produce these):
 * money must be whole, non-negative dong and quantities whole numbers.
 */
export function inputProblems(inv: InvoiceData): string[] {
  const problems: string[] = [];
  const wholeDong = (label: string, value: number | null) => {
    if (value !== null && (!Number.isSafeInteger(value) || value < 0)) {
      problems.push(`${label} must be a whole number of dong, 0 or more`);
    }
  };
  inv.line_items.forEach((item, i) => {
    const n = i + 1;
    if (!item.desc.trim()) problems.push(`line ${n}: description is empty`);
    if (!Number.isSafeInteger(item.qty) || item.qty <= 0) problems.push(`line ${n}: quantity must be a whole number above 0`);
    wholeDong(`line ${n} unit price`, item.unit_price);
    wholeDong(`line ${n} amount`, item.amount);
    if (item.vat_rate !== null && (!Number.isInteger(item.vat_rate) || item.vat_rate < 0 || item.vat_rate > 100)) {
      problems.push(`line ${n}: VAT rate must be a whole percentage`);
    }
  });
  wholeDong("subtotal", inv.subtotal);
  wholeDong("discount", inv.discount);
  wholeDong("grand total", inv.grand_total);
  for (const [rate, amount] of Object.entries(inv.vat_by_rate)) {
    if (!/^\d{1,3}$/.test(rate)) problems.push(`VAT rate "${rate}" must be a whole percentage`);
    wholeDong(`VAT ${rate}%`, amount);
  }
  if (inv.date && !/^\d{2}\/\d{2}\/\d{4}$/.test(inv.date)) problems.push("date must be DD/MM/YYYY");
  return problems;
}
