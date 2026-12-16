import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { updateTransaction } from "../lib/api";
import { FinancialsTab } from "./FinancialsTab";
import { TransactionsTable } from "./TransactionsTable";

vi.mock("../lib/api", () => {
  const empty = async () => ({ items: [] });
  return {
    fetchSuppliers: empty,
    getTransactionSuppliers: empty,
    listSupplierQuotes: async () => ({ items: [
      { id: 5, supplier_id: 1, amount: 45, currency: null },
      { id: 6, supplier_id: 2, amount: 55, currency: " " },
    ] }),
    listAssociatedCosts: empty,
    updateTransaction: vi.fn(),
    fetchClients: empty,
    getBulkTransactionSuppliers: empty,
    fetchTransactions: async () => ({
      total: 4,
      items: [
        { id: 1, client_id: 1, item_description: "Unconfirmed PO", client_quote_currency: "EUR", client_po_amount: 150, supplier_po_amount: 50 },
        { id: 2, client_id: 1, item_description: "Foreign quote", client_quote_currency: "GBP", client_quote_amount: 250, supplier_po_amount: 50 },
        { id: 3, client_id: 1, item_description: "USD PO", client_quote_currency: " usd ", client_po_amount: 200, supplier_po_amount: 50 },
        { id: 4, client_id: 1, item_description: "Unknown costs", client_po_amount: 200 },
      ],
    }),
  };
});

it("preserves an ambiguous PO and disables invoice preview while allowing supplier corrections", async () => {
  const user = userEvent.setup();
  render(<FinancialsTab
    transactionId={1} onInvoiceCreated={vi.fn()} canManageQuickBooks
    clientQuoteCurrency=" eur " clientPoAmount={150} supplierPoAmount={50}
  />);
  const amount = screen.getByLabelText<HTMLInputElement>("Client PO amount (currency unconfirmed)");
  expect(amount.value).toBe("150");
  expect(amount.readOnly).toBe(true);
  expect(screen.getByText("150.00 (currency unconfirmed)")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Preview invoice" }).hasAttribute("disabled")).toBe(true);

  expect(await screen.findByText("45.00 (currency unconfirmed)")).toBeTruthy();
  expect(screen.getByText("55.00 (currency unconfirmed)")).toBeTruthy();
  const supplier = screen.getByLabelText("Supplier PO amount (USD)");
  await user.clear(supplier);
  await user.type(supplier, "65");
  await user.click(screen.getByRole("button", { name: "Save amounts" }));
  expect(vi.mocked(updateTransaction).mock.calls).toStrictEqual([[1, { supplier_po_amount: 65 }]]);
});

it("shows a spread only for comparable amounts without inventing a missing supplier value", async () => {
  render(<MemoryRouter><TransactionsTable /></MemoryRouter>);
  await screen.findByText("Unconfirmed PO");
  const values = (name: string) => within(screen.getByRole("row", { name: new RegExp(name) }))
    .getAllByRole("cell").slice(4, 8).map(cell => cell.textContent);
  expect(values("Unconfirmed PO")).toEqual(["150.00 (currency unconfirmed)", "$50.00", "—", "—"]);
  expect(values("Foreign quote")).toEqual(["GBP 250.00", "$50.00", "—", "—"]);
  expect(values("USD PO")).toEqual(["$200.00", "$50.00", "$150.00", "75.0%"]);
  expect(values("Unknown costs")).toEqual(["$200.00", "—", "—", "—"]);
});
