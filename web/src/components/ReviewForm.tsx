import { useMutation } from "@apollo/client/react";
import { useMemo, useState, type FormEvent } from "react";
import {
  type InvoiceDraft,
  type LineDraft,
  checkDraft,
  draftFrom,
  hints,
  isChanged,
  newId,
  parseNumber,
  toCorrectionInput,
} from "../draft";
import { describeError, type ApiProblem } from "../errors";
import { formatMoney } from "../format";
import { APPROVE_INVOICE, CORRECT_INVOICE, type InvoiceDetail } from "../graphql";

const MAX_NOTE = 500;

const groupDigits = (value: number) => new Intl.NumberFormat("vi-VN").format(value);

interface Props {
  invoice: InvoiceDetail;
  /** "edit" when the invoice waits for review and the user holds a reviewer key */
  mode: "edit" | "view";
  onReload: () => void;
}

/** "Use" button next to a hint: puts the calculated value into the field. */
function UseValue({ value, onUse, label }: { value: number; onUse: (v: string) => void; label: string }) {
  return (
    <button type="button" className="link-button small" onClick={() => onUse(groupDigits(value))} aria-label={label}>
      Use
    </button>
  );
}

export function ReviewForm({ invoice, mode, onReload }: Props) {
  const original = useMemo(() => draftFrom(invoice), [invoice]);
  const [draft, setDraft] = useState<InvoiceDraft>(original);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const [approve, approveState] = useMutation(APPROVE_INVOICE);
  const [correct, correctState] = useMutation(CORRECT_INVOICE);

  const editable = mode === "edit";
  const checks = checkDraft(draft);
  const changed = isChanged(draft, original);
  const { lineSum, expectedGrandTotal } = hints(draft);
  const saving = approveState.loading || correctState.loading;

  const set = (patch: Partial<InvoiceDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setLine = (id: number, patch: Partial<LineDraft>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (checks.length > 0 || saving) return;
    setProblem(null);
    const variables = { sourceKey: invoice.sourceKey, expectedRevision: invoice.revision, note: note.trim() || null };
    try {
      if (changed) await correct({ variables: { ...variables, input: toCorrectionInput(draft) } });
      else await approve({ variables });
      // The mutation returns the updated invoice, which replaces this one in the cache
    } catch (err) {
      setProblem(describeError(err));
    }
  }

  const input = (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} readOnly={!editable} className={`field ${props.className ?? ""}`} />
  );

  return (
    <form className="review-form" onSubmit={submit} aria-label="Extracted values">
      <section className="card">
        <h2>Header</h2>
        <div className="grid-2">
          <label>
            Invoice number
            {input({ value: draft.invoiceNo, onChange: (e) => set({ invoiceNo: e.target.value }) })}
          </label>
          <label>
            Date (DD/MM/YYYY)
            {input({ value: draft.date, onChange: (e) => set({ date: e.target.value }), placeholder: "30/10/2026" })}
          </label>
        </div>
      </section>

      <section className="card">
        <h2>Line items</h2>
        <div className="table-wrap">
          <table className="lines">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Description</th>
                <th scope="col" className="num">
                  Qty
                </th>
                <th scope="col" className="num">
                  Unit price
                </th>
                <th scope="col" className="num">
                  Amount
                </th>
                <th scope="col" className="num">
                  VAT %
                </th>
                {editable && <th scope="col" aria-label="Remove line" />}
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((line, i) => {
                const qty = parseNumber(line.qty);
                const price = parseNumber(line.unitPrice);
                const product = qty !== null && price !== null ? qty * price : null;
                const mismatch = product !== null && Number.isFinite(product) && product !== parseNumber(line.amount);
                const n = i + 1;
                return (
                  <tr key={line.id}>
                    <td className="muted">{n}</td>
                    <td>
                      {input({
                        "aria-label": `Line ${n} description`,
                        value: line.description,
                        onChange: (e) => setLine(line.id, { description: e.target.value }),
                      })}
                    </td>
                    <td>
                      {input({
                        "aria-label": `Line ${n} quantity`,
                        inputMode: "numeric",
                        className: "num",
                        value: line.qty,
                        onChange: (e) => setLine(line.id, { qty: e.target.value }),
                      })}
                    </td>
                    <td>
                      {input({
                        "aria-label": `Line ${n} unit price`,
                        inputMode: "numeric",
                        className: "num",
                        value: line.unitPrice,
                        onChange: (e) => setLine(line.id, { unitPrice: e.target.value }),
                      })}
                    </td>
                    <td>
                      {input({
                        "aria-label": `Line ${n} amount`,
                        inputMode: "numeric",
                        className: `num ${mismatch ? "invalid" : ""}`,
                        value: line.amount,
                        onChange: (e) => setLine(line.id, { amount: e.target.value }),
                      })}
                      {mismatch && (
                        <div className="hint">
                          qty × price = {formatMoney(product)}{" "}
                          {editable && (
                            <UseValue
                              value={product}
                              label={`Use ${product} as line ${n} amount`}
                              onUse={(v) => setLine(line.id, { amount: v })}
                            />
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      {input({
                        "aria-label": `Line ${n} VAT rate`,
                        inputMode: "numeric",
                        className: "num narrow",
                        value: line.vatRate,
                        onChange: (e) => setLine(line.id, { vatRate: e.target.value }),
                      })}
                    </td>
                    {editable && (
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Remove line ${n}`}
                          onClick={() => set({ lines: draft.lines.filter((l) => l.id !== line.id) })}
                        >
                          ×
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {editable && (
          <button
            type="button"
            className="link-button"
            onClick={() =>
              set({ lines: [...draft.lines, { id: newId(), description: "", qty: "1", unitPrice: "", amount: "", vatRate: "" }] })
            }
          >
            + Add line
          </button>
        )}
      </section>

      <section className="card totals">
        <h2>Totals</h2>
        <label className="total-row">
          <span>Subtotal</span>
          {input({ inputMode: "numeric", className: "num", value: draft.subtotal, onChange: (e) => set({ subtotal: e.target.value }) })}
        </label>
        {lineSum !== null && lineSum !== parseNumber(draft.subtotal) && (
          <div className="hint right">
            Lines add up to {formatMoney(lineSum)}{" "}
            {editable && <UseValue value={lineSum} label={`Use ${lineSum} as subtotal`} onUse={(v) => set({ subtotal: v })} />}
          </div>
        )}
        <label className="total-row">
          <span>Discount</span>
          {input({ inputMode: "numeric", className: "num", value: draft.discount, onChange: (e) => set({ discount: e.target.value }) })}
        </label>
        {draft.vat.map((row) => (
          <div className="total-row" key={row.id}>
            <span className="vat-label">
              VAT
              {input({
                "aria-label": "VAT rate (%)",
                inputMode: "numeric",
                className: "num narrow",
                value: row.rate,
                onChange: (e) => set({ vat: draft.vat.map((v) => (v.id === row.id ? { ...v, rate: e.target.value } : v)) }),
              })}
              %
            </span>
            <span className="vat-amount">
              {input({
                "aria-label": `VAT ${row.rate}% amount`,
                inputMode: "numeric",
                className: "num",
                value: row.amount,
                onChange: (e) => set({ vat: draft.vat.map((v) => (v.id === row.id ? { ...v, amount: e.target.value } : v)) }),
              })}
              {editable && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove VAT ${row.rate}%`}
                  onClick={() => set({ vat: draft.vat.filter((v) => v.id !== row.id) })}
                >
                  ×
                </button>
              )}
            </span>
          </div>
        ))}
        {editable && (
          <button type="button" className="link-button" onClick={() => set({ vat: [...draft.vat, { id: newId(), rate: "", amount: "" }] })}>
            + Add VAT rate
          </button>
        )}
        <label className="total-row grand">
          <span>Grand total</span>
          {input({ inputMode: "numeric", className: "num", value: draft.grandTotal, onChange: (e) => set({ grandTotal: e.target.value }) })}
        </label>
        {expectedGrandTotal !== null && expectedGrandTotal !== parseNumber(draft.grandTotal) && (
          <div className="hint right">
            Subtotal − discount + VAT = {formatMoney(expectedGrandTotal)}{" "}
            {editable && (
              <UseValue value={expectedGrandTotal} label={`Use ${expectedGrandTotal} as grand total`} onUse={(v) => set({ grandTotal: v })} />
            )}
          </div>
        )}
      </section>

      <section className={checks.length === 0 ? "card checks pass" : "card checks fail"} aria-live="polite">
        <h2>{checks.length === 0 ? "✓ All checks pass" : `${checks.length} check${checks.length === 1 ? "" : "s"} failing`}</h2>
        {checks.length === 0 ? (
          <p className="muted">The same arithmetic checks the pipeline runs: line maths, subtotal, VAT per rate and grand total.</p>
        ) : (
          <ul>
            {checks.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
      </section>

      {editable && (
        <section className="card decision">
          <label>
            Note for the audit trail <span className="muted">(optional)</span>
            <textarea
              value={note}
              maxLength={MAX_NOTE}
              rows={2}
              placeholder={changed ? "e.g. Vendor confirmed the correct total by email" : "e.g. Checked every line against the PDF"}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>

          {problem && (
            <div className="alert error" role="alert">
              <strong>{problem.message}</strong>
              {problem.issues.length > 0 && (
                <ul>
                  {problem.issues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              )}
              {(problem.code === "CONFLICT" || problem.code === "NOT_REVIEWABLE") && (
                <button type="button" className="button secondary" onClick={onReload}>
                  Reload invoice
                </button>
              )}
            </div>
          )}

          <div className="actions">
            {changed && (
              <button type="button" className="button secondary" onClick={() => setDraft(original)} disabled={saving}>
                Discard changes
              </button>
            )}
            <button type="submit" className="button primary" disabled={checks.length > 0 || saving}>
              {saving ? "Saving…" : changed ? "Save corrections & approve" : "Approve as extracted"}
            </button>
          </div>
          {checks.length > 0 && <p className="muted right">Fix the failing checks to approve. Compare with the PDF on the left.</p>}
        </section>
      )}
    </form>
  );
}
