/**
 * Shapes shared by the API. Field names stay snake_case because they are exactly what the
 * Python parser Lambda writes to DynamoDB (and what invoice_parser.validate() reads).
 */

export type InvoiceStatus = "PARSED" | "NEEDS_REVIEW" | "FAILED";

export interface LineItem {
  desc: string;
  qty: number;
  unit_price: number;
  amount: number;
  vat_rate: number | null;
}

/** The fields a reviewer can check and correct. Same shape as parse_invoice() in Python. */
export interface InvoiceData {
  invoice_no: string | null;
  date: string | null;
  line_items: LineItem[];
  subtotal: number | null;
  discount: number;
  /** VAT amount per rate, keyed by the rate as a string: {"8": 576000, "10": 4344000} */
  vat_by_rate: Record<string, number>;
  grand_total: number | null;
}

export type ReviewAction = "APPROVED" | "CORRECTED";

export interface FieldChange {
  field: string;
  before: string | null;
  after: string | null;
}

/** One entry in the audit trail a reviewer leaves on an invoice. */
export interface ReviewEvent {
  action: ReviewAction;
  at: string;
  note: string | null;
  issues_before: string[];
  changes: FieldChange[];
}

/** One DynamoDB item in the invoices table. Everything except the key and status is optional. */
export interface InvoiceRecord extends Partial<InvoiceData> {
  source_key: string;
  status: InvoiceStatus;
  bucket?: string;
  received_at?: string;
  issues?: string[];
  extraction_method?: string;
  llm_model?: string;
  rule_based_issues?: string[];
  /** Bumped on every review; absent (= 0) on items the parser has just written. */
  revision?: number;
  reviewed_at?: string;
  review_history?: ReviewEvent[];
}
