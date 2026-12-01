import { describe, expect, it } from "vitest";
import { checkDraft, draftFrom, hints, isChanged, parseNumber, toCorrectionInput } from "./draft";
import { wrongTotalInvoice } from "./test/fixtures";

describe("parseNumber", () => {
  it("reads plain and grouped dong, and refuses to guess", () => {
    expect(parseNumber("1250000")).toBe(1250000);
    expect(parseNumber("1.250.000")).toBe(1250000);
    expect(parseNumber("1,250,000")).toBe(1250000);
    expect(parseNumber(" 42 ")).toBe(42);
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("12.5")).toBe(12.5); // not 125: later rejected as not whole dong
    expect(parseNumber("12k")).toBeNaN();
  });
});

describe("draft", () => {
  it("shows money grouped like the invoice and round-trips it unchanged", () => {
    const draft = draftFrom(wrongTotalInvoice());
    expect(draft.grandTotal).toBe("11.895.500");
    expect(draft.lines[0]!.unitPrice).toBe("1.350.000");
    expect(toCorrectionInput(draft)).toMatchObject({ grandTotal: 11895500, subtotal: 10805000, discount: 0 });
    expect(isChanged(draft, draftFrom(wrongTotalInvoice()))).toBe(false);
  });

  it("reports the same failing check as the pipeline", () => {
    expect(checkDraft(draftFrom(wrongTotalInvoice()))).toEqual([
      "subtotal - discount + VAT = 11885500 != grand total 11895500",
    ]);
  });

  it("passes once the total is corrected, and counts that as a change", () => {
    const original = draftFrom(wrongTotalInvoice());
    const fixed = { ...original, grandTotal: "11885500" };
    expect(checkDraft(fixed)).toEqual([]);
    expect(isChanged(fixed, original)).toBe(true);
  });

  it("reports typing problems before arithmetic", () => {
    const draft = draftFrom(wrongTotalInvoice());
    draft.lines[0]!.qty = "six";
    draft.vat.push({ id: 99, rate: "10", amount: "5" });
    expect(checkDraft(draft)).toEqual(["line 1: quantity must be a whole number above 0", "VAT 10% is listed twice"]);
  });

  it("suggests the totals the numbers imply", () => {
    expect(hints(draftFrom(wrongTotalInvoice()))).toEqual({ lineSum: 10805000, expectedGrandTotal: 11885500 });
  });
});
