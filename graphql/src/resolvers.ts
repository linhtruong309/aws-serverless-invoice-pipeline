import { GraphQLError } from "graphql";
import type { PdfLinker } from "./pdfLinks.js";
import type { InvoiceRepository } from "./repository.js";
import { ReviewError, planApproval, planCorrection } from "./review.js";
import type { FieldChange, InvoiceData, InvoiceRecord, InvoiceStatus, LineItem, ReviewEvent } from "./types.js";

export interface Context {
  repo: InvoiceRepository;
  pdfLink: PdfLinker;
  canReview: boolean;
  now: () => Date;
}

interface LineItemInput {
  description: string;
  qty: number;
  unitPrice: number;
  amount: number;
  vatRate?: number | null;
}

interface CorrectionInput {
  invoiceNo?: string | null;
  date?: string | null;
  lineItems: LineItemInput[];
  subtotal?: number | null;
  discount: number;
  vatByRate: { rate: number; amount: number }[];
  grandTotal?: number | null;
}

const newestFirst = (a: InvoiceRecord, b: InvoiceRecord) =>
  (b.received_at ?? "").localeCompare(a.received_at ?? "") || a.source_key.localeCompare(b.source_key);

/** Turns a rule violation into a GraphQL error the dashboard can read (code + list of issues). */
function toGraphQLError(err: unknown): unknown {
  if (err instanceof ReviewError) {
    return new GraphQLError(err.message, { extensions: { code: err.code, issues: err.issues } });
  }
  return err;
}

function requireReviewer(ctx: Context) {
  if (!ctx.canReview) {
    throw new GraphQLError("A valid reviewer key is needed to approve or correct invoices.", {
      extensions: { code: "UNAUTHENTICATED" },
    });
  }
}

async function load(ctx: Context, sourceKey: string): Promise<InvoiceRecord> {
  const record = await ctx.repo.get(sourceKey);
  if (!record) throw new ReviewError(`No invoice with source key ${sourceKey}.`, "NOT_FOUND");
  return record;
}

function toInvoiceData(input: CorrectionInput): InvoiceData {
  const vat: Record<string, number> = {};
  for (const { rate, amount } of input.vatByRate) {
    const key = String(rate);
    if (key in vat) throw new ReviewError(`VAT ${rate}% is listed twice.`, "INVALID_REVIEW");
    vat[key] = amount;
  }
  return {
    invoice_no: input.invoiceNo ?? null,
    date: input.date ?? null,
    line_items: input.lineItems.map((item) => ({
      desc: item.description,
      qty: item.qty,
      unit_price: item.unitPrice,
      amount: item.amount,
      vat_rate: item.vatRate ?? null,
    })),
    subtotal: input.subtotal ?? null,
    discount: input.discount,
    vat_by_rate: vat,
    grand_total: input.grandTotal ?? null,
  };
}

export const resolvers = {
  Query: {
    invoices: async (_: unknown, args: { status?: InvoiceStatus | null }, ctx: Context) =>
      (await ctx.repo.list(args.status ?? undefined)).sort(newestFirst),

    invoice: (_: unknown, args: { sourceKey: string }, ctx: Context) => ctx.repo.get(args.sourceKey),

    counts: async (_: unknown, __: unknown, ctx: Context) => {
      const all = await ctx.repo.list();
      const count = (status: InvoiceStatus) => all.filter((r) => r.status === status).length;
      return { total: all.length, parsed: count("PARSED"), needsReview: count("NEEDS_REVIEW"), failed: count("FAILED") };
    },

    canReview: (_: unknown, __: unknown, ctx: Context) => ctx.canReview,
  },

  Mutation: {
    approveInvoice: async (
      _: unknown,
      args: { sourceKey: string; expectedRevision: number; note?: string | null },
      ctx: Context,
    ) => {
      requireReviewer(ctx);
      try {
        const record = await load(ctx, args.sourceKey);
        const update = planApproval(record, args.note, ctx.now());
        return await ctx.repo.applyReview(args.sourceKey, args.expectedRevision, update);
      } catch (err) {
        throw toGraphQLError(err);
      }
    },

    correctInvoice: async (
      _: unknown,
      args: { sourceKey: string; expectedRevision: number; input: CorrectionInput; note?: string | null },
      ctx: Context,
    ) => {
      requireReviewer(ctx);
      try {
        const record = await load(ctx, args.sourceKey);
        const update = planCorrection(record, toInvoiceData(args.input), args.note, ctx.now());
        return await ctx.repo.applyReview(args.sourceKey, args.expectedRevision, update);
      } catch (err) {
        throw toGraphQLError(err);
      }
    },
  },

  Invoice: {
    sourceKey: (r: InvoiceRecord) => r.source_key,
    receivedAt: (r: InvoiceRecord) => r.received_at ?? null,
    invoiceNo: (r: InvoiceRecord) => r.invoice_no ?? null,
    date: (r: InvoiceRecord) => r.date ?? null,
    lineItems: (r: InvoiceRecord) => r.line_items ?? [],
    subtotal: (r: InvoiceRecord) => r.subtotal ?? null,
    discount: (r: InvoiceRecord) => r.discount ?? 0,
    vatByRate: (r: InvoiceRecord) =>
      Object.entries(r.vat_by_rate ?? {})
        .map(([rate, amount]) => ({ rate: Number(rate), amount }))
        .sort((a, b) => a.rate - b.rate),
    vatTotal: (r: InvoiceRecord) => Object.values(r.vat_by_rate ?? {}).reduce((sum, v) => sum + v, 0),
    grandTotal: (r: InvoiceRecord) => r.grand_total ?? null,
    issues: (r: InvoiceRecord) => r.issues ?? [],
    extractionMethod: (r: InvoiceRecord) =>
      r.extraction_method === "rules" ? "RULES" : r.extraction_method === "llm" ? "LLM" : null,
    llmModel: (r: InvoiceRecord) => r.llm_model ?? null,
    ruleBasedIssues: (r: InvoiceRecord) => r.rule_based_issues ?? [],
    revision: (r: InvoiceRecord) => r.revision ?? 0,
    reviewedAt: (r: InvoiceRecord) => r.reviewed_at ?? null,
    reviewHistory: (r: InvoiceRecord) => r.review_history ?? [],
    pdfUrl: (r: InvoiceRecord, _: unknown, ctx: Context) => ctx.pdfLink(r),
  },

  LineItem: {
    description: (item: LineItem) => item.desc,
    unitPrice: (item: LineItem) => item.unit_price,
    vatRate: (item: LineItem) => item.vat_rate ?? null,
  },

  ReviewEvent: {
    issuesBefore: (e: ReviewEvent) => e.issues_before,
    changes: (e: ReviewEvent): FieldChange[] => e.changes,
  },
};
