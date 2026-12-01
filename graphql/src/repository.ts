import type { ReviewUpdate } from "./review.js";
import { ReviewError } from "./review.js";
import type { InvoiceRecord, InvoiceStatus } from "./types.js";

/**
 * Storage the resolvers depend on. DynamoInvoiceRepository is the real one; the in-memory
 * one backs the tests and the local dev server, with the same concurrency rule.
 */
export interface InvoiceRepository {
  list(status?: InvoiceStatus): Promise<InvoiceRecord[]>;
  get(sourceKey: string): Promise<InvoiceRecord | null>;
  /**
   * Write an accepted review: new field values, status PARSED, issues cleared, revision + 1
   * and one more audit entry. Throws ReviewError("CONFLICT") if the item is no longer
   * NEEDS_REVIEW or its revision is not expectedRevision (someone else reviewed it first).
   */
  applyReview(sourceKey: string, expectedRevision: number, update: ReviewUpdate): Promise<InvoiceRecord>;
}

export const conflictError = (sourceKey: string) =>
  new ReviewError(
    `Invoice ${sourceKey} was changed while you were reviewing it. Reload it and check again.`,
    "CONFLICT",
  );

/** Applies an accepted review to an item. Shared so both repositories store the same result. */
export function reviewedRecord(current: InvoiceRecord, update: ReviewUpdate): InvoiceRecord {
  return {
    ...current,
    ...update.data,
    status: "PARSED",
    issues: [],
    revision: (current.revision ?? 0) + 1,
    reviewed_at: update.event.at,
    review_history: [...(current.review_history ?? []), update.event],
  };
}

export class InMemoryInvoiceRepository implements InvoiceRepository {
  private readonly items = new Map<string, InvoiceRecord>();

  constructor(records: InvoiceRecord[] = []) {
    for (const record of records) this.items.set(record.source_key, structuredClone(record));
  }

  async list(status?: InvoiceStatus): Promise<InvoiceRecord[]> {
    return [...this.items.values()].filter((r) => !status || r.status === status).map((r) => structuredClone(r));
  }

  async get(sourceKey: string): Promise<InvoiceRecord | null> {
    const record = this.items.get(sourceKey);
    return record ? structuredClone(record) : null;
  }

  async applyReview(sourceKey: string, expectedRevision: number, update: ReviewUpdate): Promise<InvoiceRecord> {
    const current = this.items.get(sourceKey);
    if (!current || current.status !== "NEEDS_REVIEW" || (current.revision ?? 0) !== expectedRevision) {
      throw conflictError(sourceKey);
    }
    const next = reviewedRecord(current, update);
    this.items.set(sourceKey, next);
    return structuredClone(next);
  }
}
