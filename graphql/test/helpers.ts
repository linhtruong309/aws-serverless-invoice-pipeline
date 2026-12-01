import seed from "../dev/seed.json" with { type: "json" };
import { InMemoryInvoiceRepository } from "../src/repository.js";
import type { Context } from "../src/resolvers.js";
import type { InvoiceRecord } from "../src/types.js";

/** Real pipeline output for the sample PDFs (written by scripts/export_ts_fixtures.py). */
export const seedRecords = seed as InvoiceRecord[];

export const WRONG_TOTAL = "invoice_06_wrong_total.pdf";
export const LLM_READ = "invoice_07_unfamiliar_layout.pdf";
export const CLEAN = "invoice_01_grid.pdf";

export const NOW = new Date("2026-11-30T12:00:00.000Z");

export function record(sourceKey: string): InvoiceRecord {
  const found = seedRecords.find((r) => r.source_key === sourceKey);
  if (!found) throw new Error(`no seed record ${sourceKey}`);
  return structuredClone(found);
}

export function makeContext(overrides: Partial<Context> = {}): Context {
  return {
    repo: new InMemoryInvoiceRepository(seedRecords),
    pdfLink: async (r) => `https://pdf.test/${r.source_key}`,
    canReview: true,
    now: () => NOW,
    ...overrides,
  };
}
