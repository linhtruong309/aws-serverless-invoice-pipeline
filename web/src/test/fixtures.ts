import type { InvoiceDetail } from "../graphql";

/** invoice_06 as the pipeline stored it: the printed grand total is 10,000 dong too high. */
export function wrongTotalInvoice(overrides: Partial<InvoiceDetail> = {}): InvoiceDetail & { __typename: "Invoice" } {
  return {
    __typename: "Invoice",
    sourceKey: "invoice_06_wrong_total.pdf",
    status: "NEEDS_REVIEW",
    receivedAt: "2026-11-06T09:00:00+00:00",
    invoiceNo: "DL-550231",
    date: "29/10/2026",
    grandTotal: 11895500,
    issues: ["subtotal - discount + VAT = 11885500 != grand total 11895500"],
    extractionMethod: "RULES",
    lineItems: [
      { description: "Quạt đứng công nghiệp cái", qty: 6, unitPrice: 1350000, amount: 8100000, vatRate: 10 },
      { description: "Ổ cắm điện 5m cái", qty: 15, unitPrice: 95000, amount: 1425000, vatRate: 10 },
      { description: "Bóng đèn LED 12W cái", qty: 40, unitPrice: 32000, amount: 1280000, vatRate: 10 },
    ].map((l) => ({ __typename: "LineItem", ...l })),
    subtotal: 10805000,
    discount: 0,
    vatByRate: [{ __typename: "VatAmount", rate: 10, amount: 1080500 }],
    vatTotal: 1080500,
    llmModel: null,
    ruleBasedIssues: [],
    revision: 0,
    reviewedAt: null,
    reviewHistory: [],
    pdfUrl: "/sample-pdfs/invoice_06_wrong_total.pdf",
    ...overrides,
  } as InvoiceDetail & { __typename: "Invoice" };
}
