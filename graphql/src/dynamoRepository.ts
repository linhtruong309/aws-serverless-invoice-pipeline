import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  GetCommand,
  ScanCommand,
  type ScanCommandOutput,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { InvoiceRepository } from "./repository.js";
import { conflictError } from "./repository.js";
import type { ReviewUpdate } from "./review.js";
import type { InvoiceRecord, InvoiceStatus } from "./types.js";

/**
 * Reads and reviews items in the table the parser Lambda writes.
 *
 * list() uses Scan, like the .NET query API: fine for a demo table. A real table would add a
 * global secondary index on status and paginate.
 */
export class DynamoInvoiceRepository implements InvoiceRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async list(status?: InvoiceStatus): Promise<InvoiceRecord[]> {
    const records: InvoiceRecord[] = [];
    let startKey: Record<string, unknown> | undefined;
    do {
      const page: ScanCommandOutput = await this.client.send(
        new ScanCommand({
          TableName: this.tableName,
          ExclusiveStartKey: startKey,
          ...(status && {
            FilterExpression: "#status = :status",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: { ":status": status },
          }),
        }),
      );
      records.push(...((page.Items ?? []) as InvoiceRecord[]));
      startKey = page.LastEvaluatedKey;
    } while (startKey);
    return records;
  }

  async get(sourceKey: string): Promise<InvoiceRecord | null> {
    const result = await this.client.send(new GetCommand({ TableName: this.tableName, Key: { source_key: sourceKey } }));
    return (result.Item as InvoiceRecord | undefined) ?? null;
  }

  async applyReview(sourceKey: string, expectedRevision: number, update: ReviewUpdate): Promise<InvoiceRecord> {
    // Items the parser just wrote have no revision attribute yet: that counts as revision 0
    const revisionMatches =
      expectedRevision === 0 ? "(attribute_not_exists(#revision) OR #revision = :expected)" : "#revision = :expected";

    try {
      const result = await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { source_key: sourceKey },
          // Every attribute name goes through a placeholder, so none can clash with DynamoDB's
          // long list of reserved words (DATE, STATUS, ...)
          UpdateExpression: [
            "SET #status = :parsed",
            "#invoice_no = :invoice_no",
            "#date = :date",
            "#line_items = :line_items",
            "#subtotal = :subtotal",
            "#discount = :discount",
            "#vat_by_rate = :vat_by_rate",
            "#grand_total = :grand_total",
            "#issues = :no_issues",
            "#revision = :next",
            "#reviewed_at = :at",
            "#review_history = list_append(if_not_exists(#review_history, :empty), :event)",
          ].join(", "),
          ConditionExpression: `attribute_exists(#source_key) AND #status = :needs_review AND ${revisionMatches}`,
          ExpressionAttributeNames: Object.fromEntries(UPDATED_ATTRIBUTES.map((name) => [`#${name}`, name])),
          ExpressionAttributeValues: {
            ":parsed": "PARSED",
            ":needs_review": "NEEDS_REVIEW",
            ":invoice_no": update.data.invoice_no,
            ":date": update.data.date,
            ":line_items": update.data.line_items,
            ":subtotal": update.data.subtotal,
            ":discount": update.data.discount,
            ":vat_by_rate": update.data.vat_by_rate,
            ":grand_total": update.data.grand_total,
            ":no_issues": [],
            ":expected": expectedRevision,
            ":next": expectedRevision + 1,
            ":at": update.event.at,
            ":empty": [],
            ":event": [update.event],
          },
          ReturnValues: "ALL_NEW",
        }),
      );
      return result.Attributes as InvoiceRecord;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) throw conflictError(sourceKey);
      throw err;
    }
  }
}

const UPDATED_ATTRIBUTES = [
  "source_key",
  "status",
  "invoice_no",
  "date",
  "line_items",
  "subtotal",
  "discount",
  "vat_by_rate",
  "grand_total",
  "issues",
  "revision",
  "reviewed_at",
  "review_history",
];
