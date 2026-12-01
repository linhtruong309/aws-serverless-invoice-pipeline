import { useQuery } from "@apollo/client/react";
import { Link, useSearchParams } from "react-router-dom";
import { MethodBadge, StatusBadge } from "../components/StatusBadge";
import { describeError } from "../errors";
import { formatDateTime, formatMoney } from "../format";
import { INVOICES, type Counts, type InvoiceStatus } from "../graphql";

const FILTERS: { value: InvoiceStatus | "ALL"; label: string; count: (c: Counts) => number }[] = [
  { value: "NEEDS_REVIEW", label: "Needs review", count: (c) => c.needsReview },
  { value: "PARSED", label: "Trusted", count: (c) => c.parsed },
  { value: "FAILED", label: "Unreadable", count: (c) => c.failed },
  { value: "ALL", label: "All", count: (c) => c.total },
];

export function InvoiceListPage() {
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find((f) => f.value === params.get("status"))?.value ?? "NEEDS_REVIEW";
  const { data, previousData, loading, error, refetch } = useQuery(INVOICES, {
    variables: { status: filter === "ALL" ? null : filter },
    fetchPolicy: "cache-and-network",
  });
  // Keep the last result on screen while a new filter loads, so the table does not flash
  const shown = data ?? previousData;

  return (
    <main className="page">
      <div className="page-heading">
        <div>
          <h1>Invoices</h1>
          <p className="muted">
            Invoices land here after the pipeline reads them. Anything it could not fully trust waits for a person.
          </p>
        </div>
        <button type="button" className="button secondary" onClick={() => refetch()} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <nav className="tabs" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            className={f.value === filter ? "tab active" : "tab"}
            aria-pressed={f.value === filter}
            onClick={() => setParams(f.value === "NEEDS_REVIEW" ? {} : { status: f.value })}
          >
            {f.label}
            {shown && <span className="tab-count">{f.count(shown.counts)}</span>}
          </button>
        ))}
      </nav>

      {error && (
        <p className="alert error" role="alert">
          {describeError(error).message}
        </p>
      )}

      {!shown && loading && <p className="muted">Loading invoices…</p>}

      {shown && shown.invoices.length === 0 && (
        <div className="empty">
          {filter === "NEEDS_REVIEW" ? "Nothing waiting for review. Every invoice is accounted for." : "No invoices here."}
        </div>
      )}

      {shown && shown.invoices.length > 0 && (
        <div className="table-wrap">
          <table className="invoice-table">
            <thead>
              <tr>
                <th scope="col">Invoice</th>
                <th scope="col">Date</th>
                <th scope="col" className="num">
                  Grand total
                </th>
                <th scope="col">Status</th>
                <th scope="col">What needs checking</th>
                <th scope="col">Received</th>
              </tr>
            </thead>
            <tbody>
              {shown.invoices.map((inv) => (
                <tr key={inv.sourceKey}>
                  <td>
                    <Link to={`/invoices/${encodeURIComponent(inv.sourceKey)}`} className="row-link">
                      {inv.invoiceNo ?? "(no number)"}
                    </Link>
                    <div className="file-name">{inv.sourceKey}</div>
                  </td>
                  <td>{inv.date ?? "—"}</td>
                  <td className="num">{formatMoney(inv.grandTotal)}</td>
                  <td>
                    <div className="badges">
                      <StatusBadge status={inv.status} />
                      <MethodBadge method={inv.extractionMethod} />
                    </div>
                  </td>
                  <td className="issue-cell">
                    {inv.issues.length === 0 ? <span className="muted">—</span> : inv.issues[0]}
                    {inv.issues.length > 1 && <span className="muted"> (+{inv.issues.length - 1} more)</span>}
                  </td>
                  <td className="muted">{formatDateTime(inv.receivedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
