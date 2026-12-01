export const typeDefs = /* GraphQL */ `#graphql
  """
  PARSED: every check passed (or a reviewer accepted it).
  NEEDS_REVIEW: parsed, but a check failed or the LLM fallback read it.
  FAILED: the file could not be read.
  """
  enum InvoiceStatus {
    PARSED
    NEEDS_REVIEW
    FAILED
  }

  enum ExtractionMethod {
    "Regular-expression parser"
    RULES
    "LLM fallback for layouts the rules could not read"
    LLM
  }

  enum ReviewAction {
    APPROVED
    CORRECTED
  }

  """
  Money is whole Vietnamese dong. Float, not Int, because GraphQL Int is 32-bit and a grand
  total can pass 2.1 billion dong. Values are always whole numbers.
  """
  type LineItem {
    description: String!
    qty: Int!
    unitPrice: Float!
    amount: Float!
    vatRate: Int
  }

  type VatAmount {
    rate: Int!
    amount: Float!
  }

  type FieldChange {
    field: String!
    before: String
    after: String
  }

  type ReviewEvent {
    action: ReviewAction!
    at: String!
    note: String
    "The issues the invoice had when the reviewer made this decision"
    issuesBefore: [String!]!
    changes: [FieldChange!]!
  }

  type Invoice {
    sourceKey: ID!
    status: InvoiceStatus!
    receivedAt: String
    invoiceNo: String
    date: String
    lineItems: [LineItem!]!
    subtotal: Float
    discount: Float!
    vatByRate: [VatAmount!]!
    vatTotal: Float!
    grandTotal: Float
    "Why the invoice is not trusted yet. Empty once it is PARSED."
    issues: [String!]!
    extractionMethod: ExtractionMethod
    llmModel: String
    "When the LLM read the invoice: the problems the rule-based parser hit first"
    ruleBasedIssues: [String!]!
    "Increases with every review. Send it back as expectedRevision so two reviewers cannot overwrite each other."
    revision: Int!
    reviewedAt: String
    reviewHistory: [ReviewEvent!]!
    "Short-lived link to the original PDF, so the reviewer can compare it with the extracted values"
    pdfUrl: String
  }

  type InvoiceCounts {
    total: Int!
    parsed: Int!
    needsReview: Int!
    failed: Int!
  }

  type Query {
    "Newest first, optionally filtered by status"
    invoices(status: InvoiceStatus): [Invoice!]!
    invoice(sourceKey: ID!): Invoice
    counts: InvoiceCounts!
    "True when the request carries a valid reviewer key"
    canReview: Boolean!
  }

  input LineItemInput {
    description: String!
    qty: Int!
    unitPrice: Float!
    amount: Float!
    vatRate: Int
  }

  input VatAmountInput {
    rate: Int!
    amount: Float!
  }

  input InvoiceCorrectionInput {
    invoiceNo: String
    date: String
    lineItems: [LineItemInput!]!
    subtotal: Float
    discount: Float!
    vatByRate: [VatAmountInput!]!
    grandTotal: Float
  }

  type Mutation {
    """
    Accept a NEEDS_REVIEW invoice exactly as extracted. Only allowed when its numbers already
    reconcile. Needs a reviewer key.
    """
    approveInvoice(sourceKey: ID!, expectedRevision: Int!, note: String): Invoice!
    """
    Save corrected values and accept the invoice. The corrected values must pass the same
    checks as the parser. Needs a reviewer key.
    """
    correctInvoice(sourceKey: ID!, expectedRevision: Int!, input: InvoiceCorrectionInput!, note: String): Invoice!
  }
`;
