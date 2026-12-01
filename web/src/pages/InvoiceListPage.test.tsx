import { MockedProvider } from "@apollo/client/testing/react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { createCache } from "../apollo";
import { INVOICES } from "../graphql";
import { wrongTotalInvoice } from "../test/fixtures";
import { InvoiceListPage } from "./InvoiceListPage";

const counts = { __typename: "InvoiceCounts", total: 7, parsed: 6, needsReview: 1, failed: 0 };
const summary = (inv: ReturnType<typeof wrongTotalInvoice>) => ({
  __typename: "Invoice",
  sourceKey: inv.sourceKey,
  status: inv.status,
  receivedAt: inv.receivedAt,
  invoiceNo: inv.invoiceNo,
  date: inv.date,
  grandTotal: inv.grandTotal,
  issues: inv.issues,
  extractionMethod: inv.extractionMethod,
});

describe("InvoiceListPage", () => {
  it("opens on the invoices that need review and can switch filters", async () => {
    const user = userEvent.setup();
    const mocks = [
      { request: { query: INVOICES, variables: { status: "NEEDS_REVIEW" } }, result: { data: { invoices: [summary(wrongTotalInvoice())], counts } } },
      { request: { query: INVOICES, variables: { status: "FAILED" } }, result: { data: { invoices: [], counts } } },
    ];
    render(
      <MockedProvider mocks={mocks} cache={createCache()}>
        <MemoryRouter>
          <InvoiceListPage />
        </MemoryRouter>
      </MockedProvider>,
    );

    const link = await screen.findByRole("link", { name: "DL-550231" });
    expect(link).toHaveAttribute("href", "/invoices/invoice_06_wrong_total.pdf");
    expect(screen.getByText("11.895.500 ₫")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Needs review\s*1/ })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: /Unreadable/ }));
    expect(await screen.findByText("No invoices here.")).toBeInTheDocument();
  });
});
