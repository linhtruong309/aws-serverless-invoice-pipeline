import { STATUS_LABEL } from "../format";
import type { InvoiceStatus } from "../graphql";

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  return <span className={`badge badge-${status.toLowerCase().replace("_", "-")}`}>{STATUS_LABEL[status]}</span>;
}

export function MethodBadge({ method }: { method: "RULES" | "LLM" | null }) {
  if (method !== "LLM") return null;
  return (
    <span className="badge badge-llm" title="The rule-based parser could not read this layout, so an LLM extracted it">
      Read by LLM
    </span>
  );
}
