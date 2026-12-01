import { useQuery } from "@apollo/client/react";
import { Link, useParams } from "react-router-dom";
import { ReviewForm } from "../components/ReviewForm";
import { MethodBadge, StatusBadge } from "../components/StatusBadge";
import { describeError } from "../errors";
import { formatDateTime, formatMoney } from "../format";
import { CAN_REVIEW, INVOICE, type InvoiceDetail } from "../graphql";
import { useReviewerKey } from "../reviewerKey";

function PdfPanel({ invoice }: { invoice: InvoiceDetail }) {
  if (!invoice.pdfUrl) return <div className="pdf-panel empty">No PDF is linked to this invoice.</div>;
  return (
    <div className="pdf-panel">
      {/* The fragment only tells the browser's PDF viewer how to open it; it is never sent to S3 */}
      <iframe src={`${invoice.pdfUrl}#view=FitH&navpanes=0`} title={`Original PDF: ${invoice.sourceKey}`} />
      <a href={invoice.pdfUrl} target="_blank" rel="noreferrer" className="muted small">
        Open the PDF in a new tab
      </a>
    </div>
  );
}

/** Audit values are stored as text; show whole numbers as money so they read like the form. */
const showValue = (value: string | null, empty: string) =>
  value === null ? empty : /^\d+$/.test(value) ? formatMoney(Number(value)) : value;

function History({ invoice }: { invoice: InvoiceDetail }) {
  if (invoice.reviewHistory.length === 0) return null;
  return (
    <section className="card">
      <h2>Review history</h2>
      <ol className="history">
        {invoice.reviewHistory.map((event) => (
          <li key={event.at}>
            <div>
              <strong>{event.action === "APPROVED" ? "Approved as extracted" : "Corrected and approved"}</strong>{" "}
              <span className="muted">{formatDateTime(event.at)}</span>
            </div>
            {event.note && <blockquote>{event.note}</blockquote>}
            {event.changes.length > 0 && (
              <ul className="changes">
                {event.changes.map((c) => (
                  <li key={c.field}>
                    {c.field}: <del>{showValue(c.before, "(empty)")}</del> → <ins>{showValue(c.after, "(removed)")}</ins>
                  </li>
                ))}
              </ul>
            )}
            {event.issuesBefore.length > 0 && (
              <p className="muted small">Resolved: {event.issuesBefore.join("; ")}</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function ReviewPage() {
  const { sourceKey = "" } = useParams();
  const { reviewerKey } = useReviewerKey();
  const { data, loading, error, refetch } = useQuery(INVOICE, { variables: { sourceKey } });
  const access = useQuery(CAN_REVIEW, { skip: !reviewerKey });
  const canReview = Boolean(reviewerKey) && access.data?.canReview === true;

  const invoice = data?.invoice;
  const back = (
    <Link to="/" className="back-link">
      ← All invoices
    </Link>
  );

  if (error) {
    return (
      <main className="page">
        {back}
        <p className="alert error" role="alert">
          {describeError(error).message}
        </p>
      </main>
    );
  }
  if (loading && !invoice) {
    return (
      <main className="page">
        {back}
        <p className="muted">Loading invoice…</p>
      </main>
    );
  }
  if (!invoice) {
    return (
      <main className="page">
        {back}
        <p className="alert">No invoice called “{sourceKey}”.</p>
      </main>
    );
  }

  const waiting = invoice.status === "NEEDS_REVIEW";
  const justReviewed = invoice.status === "PARSED" && invoice.reviewHistory.length > 0;

  return (
    <main className="page review-page">
      {back}
      <header className="review-header">
        <div>
          <h1>{invoice.invoiceNo ?? "Invoice without a number"}</h1>
          <p className="muted">
            {invoice.sourceKey} · received {formatDateTime(invoice.receivedAt)}
          </p>
        </div>
        <div className="badges">
          <StatusBadge status={invoice.status} />
          <MethodBadge method={invoice.extractionMethod} />
        </div>
      </header>

      {justReviewed && (
        <p className="alert success" role="status">
          Reviewed {formatDateTime(invoice.reviewedAt)}. This invoice is now trusted and counts towards the totals.
        </p>
      )}

      {invoice.issues.length > 0 && (
        <section className="alert warning">
          <strong>Why the pipeline flagged it</strong>
          <ul>
            {invoice.issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </section>
      )}

      {invoice.extractionMethod === "LLM" && (
        <details className="llm-note">
          <summary>
            The rule-based parser could not read this layout, so {invoice.llmModel ?? "an LLM"} extracted it. Check every
            value against the PDF.
          </summary>
          <p className="muted small">What the rules ran into: {invoice.ruleBasedIssues.join("; ") || "nothing recorded"}</p>
        </details>
      )}

      {waiting && !canReview && (
        <p className="alert">
          {reviewerKey && access.data?.canReview === false
            ? "Your reviewer key was not accepted, so you can look but not approve."
            : "Sign in with the reviewer key (top right) to approve or correct this invoice."}
        </p>
      )}

      {invoice.status === "FAILED" ? (
        <p className="alert error">The file could not be read, so there are no values to review. Re-upload a text-based PDF.</p>
      ) : (
        <div className="split">
          <PdfPanel invoice={invoice} />
          <div className="review-side">
            <ReviewForm
              key={`${invoice.sourceKey}@${invoice.revision}`}
              invoice={invoice}
              mode={waiting && canReview ? "edit" : "view"}
              onReload={() => refetch()}
            />
            <History invoice={invoice} />
          </div>
        </div>
      )}
    </main>
  );
}
