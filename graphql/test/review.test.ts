import { describe, expect, it } from "vitest";
import { ReviewError, dataOf, diff, planApproval, planCorrection } from "../src/review.js";
import { CLEAN, LLM_READ, NOW, WRONG_TOTAL, record } from "./helpers.js";

function reviewError(fn: () => unknown): ReviewError {
  try {
    fn();
  } catch (err) {
    if (err instanceof ReviewError) return err;
    throw err;
  }
  throw new Error("expected a ReviewError");
}

describe("planApproval", () => {
  it("approves an LLM-read invoice whose numbers reconcile, keeping the issues it resolved", () => {
    const inv = record(LLM_READ);
    const update = planApproval(inv, "  Matches the PDF  ", NOW);

    expect(update.data).toEqual(dataOf(inv));
    expect(update.event).toEqual({
      action: "APPROVED",
      at: NOW.toISOString(),
      note: "Matches the PDF",
      issues_before: ["extracted by LLM: human review required"],
      changes: [],
    });
  });

  it("refuses to approve numbers that do not add up", () => {
    const err = reviewError(() => planApproval(record(WRONG_TOTAL), null, NOW));
    expect(err.code).toBe("INVALID_REVIEW");
    expect(err.issues).toEqual(["subtotal - discount + VAT = 11885500 != grand total 11895500"]);
  });

  it("only reviews NEEDS_REVIEW invoices", () => {
    expect(reviewError(() => planApproval(record(CLEAN), null, NOW)).code).toBe("NOT_REVIEWABLE");
    const failed = { source_key: "broken.pdf", status: "FAILED" as const, issues: ["parser error"] };
    expect(reviewError(() => planApproval(failed, null, NOW)).code).toBe("NOT_REVIEWABLE");
  });

  it("limits the note length", () => {
    expect(reviewError(() => planApproval(record(LLM_READ), "x".repeat(501), NOW)).code).toBe("INVALID_REVIEW");
  });
});

describe("planCorrection", () => {
  // invoice_06 prints a grand total 10,000 dong too high; the lines and VAT are right
  const fixedTotal = () => ({ ...dataOf(record(WRONG_TOTAL)), grand_total: 11885500 });

  it("accepts a correction that passes validation and records the change", () => {
    const update = planCorrection(record(WRONG_TOTAL), fixedTotal(), "Vendor confirmed by phone", NOW);

    expect(update.data.grand_total).toBe(11885500);
    expect(update.event.action).toBe("CORRECTED");
    expect(update.event.changes).toEqual([{ field: "grand total", before: "11895500", after: "11885500" }]);
    expect(update.event.issues_before).toEqual(["subtotal - discount + VAT = 11885500 != grand total 11895500"]);
  });

  it("rejects a correction that still does not add up", () => {
    const err = reviewError(() =>
      planCorrection(record(WRONG_TOTAL), { ...fixedTotal(), grand_total: 1 }, null, NOW),
    );
    expect(err.code).toBe("INVALID_REVIEW");
    expect(err.issues).toEqual(["subtotal - discount + VAT = 11885500 != grand total 1"]);
  });

  it("rejects values a person typed wrongly before checking the arithmetic", () => {
    const bad = { ...fixedTotal(), discount: 0.5 };
    const err = reviewError(() => planCorrection(record(WRONG_TOTAL), bad, null, NOW));
    expect(err.issues).toEqual(["discount must be a whole number of dong, 0 or more"]);
  });

  it("asks for approve when nothing changed", () => {
    const inv = record(LLM_READ);
    const err = reviewError(() => planCorrection(inv, dataOf(inv), null, NOW));
    expect(err.message).toMatch(/Use approve/);
  });

  it("trims text fields before saving", () => {
    const inv = record(WRONG_TOTAL);
    const data = fixedTotal();
    data.invoice_no = `  ${data.invoice_no}  `;
    expect(planCorrection(inv, data, null, NOW).data.invoice_no).toBe(dataOf(inv).invoice_no);
  });
});

describe("diff", () => {
  it("lists changed, added and removed lines and VAT rates", () => {
    const before = dataOf(record(LLM_READ));
    const after = structuredClone(before);
    after.line_items[0]!.qty += 1;
    after.line_items.pop();
    after.line_items.push({ desc: "Phí vận chuyển", qty: 1, unit_price: 50000, amount: 50000, vat_rate: null });
    after.vat_by_rate = { ...after.vat_by_rate, "5": 0 };

    const changes = diff(before, after);
    const last = before.line_items.length;
    expect(changes.map((c) => c.field)).toEqual([
      "line 1 qty",
      `line ${last} description`,
      `line ${last} qty`,
      `line ${last} unit price`,
      `line ${last} amount`,
      `line ${last} VAT rate`,
      "VAT 5%",
    ]);
    expect(changes.at(-1)).toEqual({ field: "VAT 5%", before: null, after: "0" });
  });
});
