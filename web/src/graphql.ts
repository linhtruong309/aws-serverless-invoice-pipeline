import { gql, type TypedDocumentNode } from "@apollo/client";

export type InvoiceStatus = "PARSED" | "NEEDS_REVIEW" | "FAILED";

export interface LineItem {
  description: string;
  qty: number;
  unitPrice: number;
  amount: number;
  vatRate: number | null;
}

export interface VatAmount {
  rate: number;
  amount: number;
}

export interface FieldChange {
  field: string;
  before: string | null;
  after: string | null;
}

export interface ReviewEvent {
  action: "APPROVED" | "CORRECTED";
  at: string;
  note: string | null;
  issuesBefore: string[];
  changes: FieldChange[];
}

export interface InvoiceSummary {
  sourceKey: string;
  status: InvoiceStatus;
  receivedAt: string | null;
  invoiceNo: string | null;
  date: string | null;
  grandTotal: number | null;
  issues: string[];
  extractionMethod: "RULES" | "LLM" | null;
}

export interface InvoiceDetail extends InvoiceSummary {
  lineItems: LineItem[];
  subtotal: number | null;
  discount: number;
  vatByRate: VatAmount[];
  vatTotal: number;
  llmModel: string | null;
  ruleBasedIssues: string[];
  revision: number;
  reviewedAt: string | null;
  reviewHistory: ReviewEvent[];
  pdfUrl: string | null;
}

export interface Counts {
  total: number;
  parsed: number;
  needsReview: number;
  failed: number;
}

const SUMMARY_FIELDS = gql`
  fragment InvoiceSummaryFields on Invoice {
    sourceKey
    status
    receivedAt
    invoiceNo
    date
    grandTotal
    issues
    extractionMethod
  }
`;

const DETAIL_FIELDS = gql`
  fragment InvoiceDetailFields on Invoice {
    ...InvoiceSummaryFields
    lineItems {
      description
      qty
      unitPrice
      amount
      vatRate
    }
    subtotal
    discount
    vatByRate {
      rate
      amount
    }
    vatTotal
    llmModel
    ruleBasedIssues
    revision
    reviewedAt
    reviewHistory {
      action
      at
      note
      issuesBefore
      changes {
        field
        before
        after
      }
    }
    pdfUrl
  }
  ${SUMMARY_FIELDS}
`;

export const INVOICES: TypedDocumentNode<
  { invoices: InvoiceSummary[]; counts: Counts },
  { status?: InvoiceStatus | null }
> = gql`
  query Invoices($status: InvoiceStatus) {
    invoices(status: $status) {
      ...InvoiceSummaryFields
    }
    counts {
      total
      parsed
      needsReview
      failed
    }
  }
  ${SUMMARY_FIELDS}
`;

export const INVOICE: TypedDocumentNode<{ invoice: InvoiceDetail | null }, { sourceKey: string }> = gql`
  query Invoice($sourceKey: ID!) {
    invoice(sourceKey: $sourceKey) {
      ...InvoiceDetailFields
    }
  }
  ${DETAIL_FIELDS}
`;

export const CAN_REVIEW: TypedDocumentNode<{ canReview: boolean }, Record<string, never>> = gql`
  query CanReview {
    canReview
  }
`;

export interface CorrectionInput {
  invoiceNo: string | null;
  date: string | null;
  lineItems: LineItem[];
  subtotal: number | null;
  discount: number;
  vatByRate: VatAmount[];
  grandTotal: number | null;
}

export const APPROVE_INVOICE: TypedDocumentNode<
  { approveInvoice: InvoiceDetail },
  { sourceKey: string; expectedRevision: number; note: string | null }
> = gql`
  mutation ApproveInvoice($sourceKey: ID!, $expectedRevision: Int!, $note: String) {
    approveInvoice(sourceKey: $sourceKey, expectedRevision: $expectedRevision, note: $note) {
      ...InvoiceDetailFields
    }
  }
  ${DETAIL_FIELDS}
`;

export const CORRECT_INVOICE: TypedDocumentNode<
  { correctInvoice: InvoiceDetail },
  { sourceKey: string; expectedRevision: number; input: CorrectionInput; note: string | null }
> = gql`
  mutation CorrectInvoice($sourceKey: ID!, $expectedRevision: Int!, $input: InvoiceCorrectionInput!, $note: String) {
    correctInvoice(sourceKey: $sourceKey, expectedRevision: $expectedRevision, input: $input, note: $note) {
      ...InvoiceDetailFields
    }
  }
  ${DETAIL_FIELDS}
`;
