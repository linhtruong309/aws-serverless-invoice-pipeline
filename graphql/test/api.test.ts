/** End-to-end through Apollo: real schema and resolvers, in-memory storage. */
import { describe, expect, it } from "vitest";
import type { Context } from "../src/resolvers.js";
import { createServer } from "../src/server.js";
import { CLEAN, LLM_READ, NOW, WRONG_TOTAL, makeContext } from "./helpers.js";

const server = createServer();

async function run(query: string, variables: Record<string, unknown> = {}, ctx: Context = makeContext()) {
  const res = await server.executeOperation({ query, variables }, { contextValue: ctx });
  if (res.body.kind !== "single") throw new Error("expected a single result");
  return res.body.singleResult;
}

const INVOICE_FIELDS = `
  sourceKey status revision invoiceNo grandTotal vatTotal issues extractionMethod pdfUrl
  lineItems { description qty unitPrice amount vatRate }
  vatByRate { rate amount }
  reviewHistory { action at note issuesBefore changes { field before after } }
`;

const APPROVE = `mutation($key: ID!, $rev: Int!, $note: String) {
  approveInvoice(sourceKey: $key, expectedRevision: $rev, note: $note) { ${INVOICE_FIELDS} }
}`;

const CORRECT = `mutation($key: ID!, $rev: Int!, $input: InvoiceCorrectionInput!) {
  correctInvoice(sourceKey: $key, expectedRevision: $rev, input: $input) { ${INVOICE_FIELDS} }
}`;

/** The correction a reviewer makes to invoice_06: the printed total is 10,000 too high. */
async function wrongTotalFixedInput(ctx: Context) {
  const res = await run(
    `query($key: ID!) { invoice(sourceKey: $key) {
      invoiceNo date subtotal discount grandTotal
      lineItems { description qty unitPrice amount vatRate }
      vatByRate { rate amount }
    } }`,
    { key: WRONG_TOTAL },
    ctx,
  );
  const inv = (res.data as { invoice: { vatByRate: { rate: number; amount: number }[] } }).invoice;
  return { ...inv, grandTotal: 11885500 };
}

describe("queries", () => {
  it("lists invoices newest first and filters by status", async () => {
    const all = await run(`{ invoices { sourceKey } }`);
    const keys = (all.data as { invoices: { sourceKey: string }[] }).invoices.map((i) => i.sourceKey);
    expect(keys[0]).toBe(LLM_READ); // received last in the seed
    expect(keys).toHaveLength(7);

    const flagged = await run(`{ invoices(status: NEEDS_REVIEW) { sourceKey } }`);
    expect((flagged.data as { invoices: unknown[] }).invoices).toEqual([{ sourceKey: LLM_READ }, { sourceKey: WRONG_TOTAL }]);
  });

  it("returns one invoice in GraphQL shape with a PDF link", async () => {
    const res = await run(`query($key: ID!) { invoice(sourceKey: $key) { ${INVOICE_FIELDS} } }`, { key: LLM_READ });
    expect(res.errors).toBeUndefined();
    expect(res.data?.invoice).toMatchObject({
      status: "NEEDS_REVIEW",
      revision: 0,
      extractionMethod: "LLM",
      grandTotal: 33550000,
      vatTotal: 3050000,
      vatByRate: [{ rate: 10, amount: 3050000 }],
      pdfUrl: `https://pdf.test/${LLM_READ}`,
      reviewHistory: [],
    });
  });

  it("returns null for an unknown invoice and counts by status", async () => {
    const res = await run(`{ invoice(sourceKey: "nope.pdf") { sourceKey } counts { total parsed needsReview failed } }`);
    expect(res.data).toEqual({ invoice: null, counts: { total: 7, parsed: 5, needsReview: 2, failed: 0 } });
  });

  it("tells the client whether it may review", async () => {
    expect((await run(`{ canReview }`)).data).toEqual({ canReview: true });
    expect((await run(`{ canReview }`, {}, makeContext({ canReview: false }))).data).toEqual({ canReview: false });
  });
});

describe("approveInvoice", () => {
  it("accepts the invoice and records who-did-what in the history", async () => {
    const ctx = makeContext();
    const res = await run(APPROVE, { key: LLM_READ, rev: 0, note: "Checked against PDF" }, ctx);

    expect(res.errors).toBeUndefined();
    expect(res.data?.approveInvoice).toMatchObject({
      status: "PARSED",
      revision: 1,
      issues: [],
      reviewHistory: [
        {
          action: "APPROVED",
          at: NOW.toISOString(),
          note: "Checked against PDF",
          issuesBefore: ["extracted by LLM: human review required"],
          changes: [],
        },
      ],
    });
    expect((await ctx.repo.get(LLM_READ))?.status).toBe("PARSED");
  });

  it("needs a reviewer key, and does not leak a stack trace", async () => {
    const ctx = makeContext({ canReview: false });
    const res = await run(APPROVE, { key: LLM_READ, rev: 0 }, ctx);
    expect(res.errors?.[0]?.extensions?.code).toBe("UNAUTHENTICATED");
    expect(res.errors?.[0]?.extensions?.stacktrace).toBeUndefined();
    expect((await ctx.repo.get(LLM_READ))?.status).toBe("NEEDS_REVIEW");
  });

  it("returns the failed checks when the numbers do not add up", async () => {
    const res = await run(APPROVE, { key: WRONG_TOTAL, rev: 0 });
    expect(res.errors?.[0]?.extensions).toMatchObject({
      code: "INVALID_REVIEW",
      issues: ["subtotal - discount + VAT = 11885500 != grand total 11895500"],
    });
  });

  it("refuses invoices that are not waiting for review, or do not exist", async () => {
    expect((await run(APPROVE, { key: CLEAN, rev: 0 })).errors?.[0]?.extensions?.code).toBe("NOT_REVIEWABLE");
    expect((await run(APPROVE, { key: "nope.pdf", rev: 0 })).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
  });

  it("stops a second reviewer from overwriting the first", async () => {
    const ctx = makeContext();
    const fixed = await wrongTotalFixedInput(ctx);
    // Reviewer A corrects the invoice first...
    expect((await run(CORRECT, { key: WRONG_TOTAL, rev: 0, input: fixed }, ctx)).errors).toBeUndefined();
    // ...then reviewer B, still looking at revision 0, tries to correct it too
    const late = await run(CORRECT, { key: WRONG_TOTAL, rev: 0, input: { ...fixed, invoiceNo: "B-WAS-HERE" } }, ctx);
    expect(late.errors?.[0]?.extensions?.code).toBe("NOT_REVIEWABLE");
  });
});

describe("correctInvoice", () => {
  it("saves corrected values once they pass the parser's checks", async () => {
    const ctx = makeContext();
    const res = await run(CORRECT, { key: WRONG_TOTAL, rev: 0, input: await wrongTotalFixedInput(ctx) }, ctx);

    expect(res.errors).toBeUndefined();
    expect(res.data?.correctInvoice).toMatchObject({
      status: "PARSED",
      revision: 1,
      grandTotal: 11885500,
      issues: [],
      reviewHistory: [{ action: "CORRECTED", changes: [{ field: "grand total", before: "11895500", after: "11885500" }] }],
    });
  });

  it("rejects a revision that is out of date", async () => {
    const ctx = makeContext();
    const res = await run(CORRECT, { key: WRONG_TOTAL, rev: 3, input: await wrongTotalFixedInput(ctx) }, ctx);
    expect(res.errors?.[0]?.extensions?.code).toBe("CONFLICT");
  });

  it("rejects duplicate VAT rates", async () => {
    const ctx = makeContext();
    const input = await wrongTotalFixedInput(ctx);
    const vat = input.vatByRate;
    const res = await run(CORRECT, { key: WRONG_TOTAL, rev: 0, input: { ...input, vatByRate: [...vat, vat[0]] } }, ctx);
    expect(res.errors?.[0]?.message).toMatch(/listed twice/);
  });
});
