/**
 * The review form keeps what the reviewer typed as text (so half-typed numbers are allowed)
 * and converts it to numbers only to check or save it. The checks are the API's own
 * validate(), imported from ../graphql/src, so the form shows exactly what the server will say.
 */
import { inputProblems, validate } from "@shared/validation";
import type { InvoiceData } from "@shared/types";
import type { CorrectionInput, InvoiceDetail } from "./graphql";

export interface LineDraft {
  id: number;
  description: string;
  qty: string;
  unitPrice: string;
  amount: string;
  vatRate: string;
}

export interface VatDraft {
  id: number;
  rate: string;
  amount: string;
}

export interface InvoiceDraft {
  invoiceNo: string;
  date: string;
  lines: LineDraft[];
  subtotal: string;
  discount: string;
  vat: VatDraft[];
  grandTotal: string;
}

let nextId = 1;
export const newId = () => nextId++;

const text = (value: number | string | null | undefined) => (value === null || value === undefined ? "" : String(value));

const grouping = new Intl.NumberFormat("vi-VN", { useGrouping: true, maximumFractionDigits: 0 });
/** Money is shown grouped like the printed invoice ("12.800.000"); parseNumber reads it back. */
const money = (value: number | null | undefined) => (value === null || value === undefined ? "" : grouping.format(value));

export function draftFrom(invoice: InvoiceDetail): InvoiceDraft {
  return {
    invoiceNo: text(invoice.invoiceNo),
    date: text(invoice.date),
    lines: invoice.lineItems.map((item) => ({
      id: newId(),
      description: item.description,
      qty: text(item.qty),
      unitPrice: money(item.unitPrice),
      amount: money(item.amount),
      vatRate: text(item.vatRate),
    })),
    subtotal: money(invoice.subtotal),
    discount: money(invoice.discount),
    vat: invoice.vatByRate.map((v) => ({ id: newId(), rate: text(v.rate), amount: money(v.amount) })),
    grandTotal: money(invoice.grandTotal),
  };
}

const GROUPED = /^\d{1,3}(?:[.,\s]\d{3})+$/;

/**
 * "" -> null, "1250000" and "1.250.000" -> 1250000. Anything else that is not a number
 * becomes NaN, which the input checks report. "12.5" stays 12.5 (and is then rejected as not
 * whole dong) rather than silently turning into 125.
 */
export function parseNumber(raw: string): number | null {
  const value = raw.trim();
  if (value === "") return null;
  if (GROUPED.test(value)) return Number(value.replace(/[.,\s]/g, ""));
  return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
}

/** Snake_case shape the shared validate() expects. */
export function toInvoiceData(draft: InvoiceDraft): InvoiceData {
  const vat: Record<string, number> = {};
  for (const row of draft.vat) {
    const rate = row.rate.trim();
    if (rate !== "") vat[rate] = parseNumber(row.amount) ?? Number.NaN;
  }
  return {
    invoice_no: draft.invoiceNo.trim() || null,
    date: draft.date.trim() || null,
    line_items: draft.lines.map((line) => ({
      desc: line.description,
      qty: parseNumber(line.qty) ?? Number.NaN,
      unit_price: parseNumber(line.unitPrice) ?? Number.NaN,
      amount: parseNumber(line.amount) ?? Number.NaN,
      vat_rate: parseNumber(line.vatRate),
    })),
    subtotal: parseNumber(draft.subtotal),
    discount: parseNumber(draft.discount) ?? 0,
    vat_by_rate: vat,
    grand_total: parseNumber(draft.grandTotal),
  };
}

export function toCorrectionInput(draft: InvoiceDraft): CorrectionInput {
  const data = toInvoiceData(draft);
  return {
    invoiceNo: data.invoice_no,
    date: data.date,
    lineItems: data.line_items.map((item) => ({
      description: item.desc.trim(),
      qty: item.qty,
      unitPrice: item.unit_price,
      amount: item.amount,
      vatRate: item.vat_rate,
    })),
    subtotal: data.subtotal,
    discount: data.discount,
    vatByRate: Object.entries(data.vat_by_rate).map(([rate, amount]) => ({ rate: Number(rate), amount })),
    grandTotal: data.grand_total,
  };
}

/**
 * Everything wrong with the draft, in the order a reviewer should fix it. Typing problems
 * come first: until the values are real numbers, the arithmetic checks would only add noise.
 */
export function checkDraft(draft: InvoiceDraft): string[] {
  const data = toInvoiceData(draft);
  const problems = inputProblems(data);
  const duplicateRates = draft.vat
    .map((row) => row.rate.trim())
    .filter((rate, i, all) => rate !== "" && all.indexOf(rate) !== i);
  for (const rate of new Set(duplicateRates)) problems.push(`VAT ${rate}% is listed twice`);
  if (draft.vat.some((row) => row.rate.trim() === "" && row.amount.trim() !== "")) problems.push("a VAT amount has no rate");
  return problems.length > 0 ? problems : validate(data);
}

export function isChanged(draft: InvoiceDraft, original: InvoiceDraft): boolean {
  return JSON.stringify(toCorrectionInput(draft)) !== JSON.stringify(toCorrectionInput(original));
}

/** Numbers that help the reviewer see what the totals should be. */
export function hints(draft: InvoiceDraft) {
  const data = toInvoiceData(draft);
  const lineSum = data.line_items.reduce((sum, item) => sum + item.amount, 0);
  const vatSum = Object.values(data.vat_by_rate).reduce((sum, v) => sum + v, 0);
  const expectedGrandTotal = data.subtotal === null ? Number.NaN : data.subtotal - data.discount + vatSum;
  return {
    lineSum: Number.isFinite(lineSum) ? lineSum : null,
    expectedGrandTotal: Number.isFinite(expectedGrandTotal) ? expectedGrandTotal : null,
  };
}
