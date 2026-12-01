import { MockedProvider } from "@apollo/client/testing/react";
import type { MockLink } from "@apollo/client/testing";
import { GraphQLError } from "graphql";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { createCache } from "../apollo";
import { APPROVE_INVOICE, CAN_REVIEW, CORRECT_INVOICE, INVOICE } from "../graphql";
import { ReviewerKeyProvider } from "../reviewerKey";
import { wrongTotalInvoice } from "../test/fixtures";
import { ReviewPage } from "./ReviewPage";

const KEY = "invoice_06_wrong_total.pdf";

const invoiceMock = (invoice = wrongTotalInvoice()): MockLink.MockedResponse => ({
  request: { query: INVOICE, variables: { sourceKey: KEY } },
  result: { data: { invoice } },
});

const canReviewMock = (canReview: boolean): MockLink.MockedResponse => ({
  request: { query: CAN_REVIEW },
  result: { data: { canReview } },
});

function renderPage(mocks: MockLink.MockedResponse[], reviewerKey: string | null) {
  return render(
    <MockedProvider mocks={mocks} cache={createCache()}>
      <ReviewerKeyProvider initialKey={reviewerKey}>
        <MemoryRouter initialEntries={[`/invoices/${encodeURIComponent(KEY)}`]}>
          <Routes>
            <Route path="/invoices/:sourceKey" element={<ReviewPage />} />
          </Routes>
        </MemoryRouter>
      </ReviewerKeyProvider>
    </MockedProvider>,
  );
}

describe("ReviewPage", () => {
  it("lets anyone look, but only a reviewer can act", async () => {
    renderPage([invoiceMock()], null);

    expect(await screen.findByRole("heading", { name: "DL-550231" })).toBeInTheDocument();
    expect(screen.getByText(/Sign in with the reviewer key/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Invoice number" })).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: /approve/i })).not.toBeInTheDocument();
    expect(screen.getByTitle(`Original PDF: ${KEY}`)).toBeInTheDocument();
  });

  it("blocks approval until the numbers add up, then saves the correction", async () => {
    const user = userEvent.setup();
    const corrected = wrongTotalInvoice({
      status: "PARSED",
      grandTotal: 11885500,
      issues: [],
      revision: 1,
      reviewedAt: "2026-11-30T12:00:00.000Z",
      reviewHistory: [
        {
          __typename: "ReviewEvent",
          action: "CORRECTED",
          at: "2026-11-30T12:00:00.000Z",
          note: "Vendor confirmed",
          issuesBefore: ["subtotal - discount + VAT = 11885500 != grand total 11895500"],
          changes: [{ __typename: "FieldChange", field: "grand total", before: "11895500", after: "11885500" }],
        },
      ] as never,
    });
    const before = wrongTotalInvoice();
    const correctMock: MockLink.MockedResponse = {
      request: {
        query: CORRECT_INVOICE,
        variables: {
          sourceKey: KEY,
          expectedRevision: 0,
          note: "Vendor confirmed",
          input: {
            invoiceNo: "DL-550231",
            date: "29/10/2026",
            lineItems: before.lineItems.map(({ description, qty, unitPrice, amount, vatRate }) => ({
              description,
              qty,
              unitPrice,
              amount,
              vatRate,
            })),
            subtotal: 10805000,
            discount: 0,
            vatByRate: [{ rate: 10, amount: 1080500 }],
            grandTotal: 11885500,
          },
        },
      },
      result: { data: { correctInvoice: corrected } },
    };

    renderPage([invoiceMock(), canReviewMock(true), correctMock], "secret");

    const approve = await screen.findByRole("button", { name: "Approve as extracted" });
    expect(approve).toBeDisabled();
    expect(screen.getByText("1 check failing")).toBeInTheDocument();

    // The form suggests the total the other numbers imply
    await user.click(screen.getByRole("button", { name: "Use 11885500 as grand total" }));
    expect(screen.getByText("✓ All checks pass")).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: /note for the audit trail/i }), "Vendor confirmed");
    await user.click(screen.getByRole("button", { name: "Save corrections & approve" }));

    expect(await screen.findByText(/This invoice is now trusted/)).toBeInTheDocument();
    const history = screen.getByRole("heading", { name: "Review history" }).closest("section")!;
    expect(within(history).getByText("Corrected and approved")).toBeInTheDocument();
    expect(within(history).getByText("11.885.500 ₫")).toBeInTheDocument();
  });

  it("shows why the server refused and offers a reload on a conflict", async () => {
    const user = userEvent.setup();
    const clean = wrongTotalInvoice({ grandTotal: 11885500, issues: ["extracted by LLM: human review required"], extractionMethod: "LLM" });
    const approveMock: MockLink.MockedResponse = {
      request: { query: APPROVE_INVOICE, variables: { sourceKey: KEY, expectedRevision: 0, note: null } },
      result: {
        errors: [
          new GraphQLError("Invoice was changed while you were reviewing it. Reload it and check again.", {
            extensions: { code: "CONFLICT", issues: [] },
          }),
        ],
      },
    };

    renderPage([invoiceMock(clean), canReviewMock(true), approveMock], "secret");

    expect(await screen.findByText(/an LLM extracted it|extracted it\./)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Approve as extracted" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("was changed while you were reviewing it");
    expect(screen.getByRole("button", { name: "Reload invoice" })).toBeInTheDocument();
  });

  it("tells the user when their reviewer key is wrong", async () => {
    renderPage([invoiceMock(), canReviewMock(false)], "typo");
    expect(await screen.findByText(/reviewer key was not accepted/)).toBeInTheDocument();
  });
});
