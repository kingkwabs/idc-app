import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import * as api from "../lib/api";
import TransactionWorkspace from "./TransactionWorkspace";

vi.mock("../lib/api", async (original) => ({
  ...(await original<typeof api>()),
  fetchClients: vi.fn(),
  fetchTransactions: vi.fn(),
  fetchTransactionYears: vi.fn(),
  fetchTransactionSummary: vi.fn(),
  getBulkTransactionSuppliers: vi.fn(),
  fetchClientMetrics: vi.fn(),
}));

const totals = { all: 105, active: 81, transit: 16, hold: 6, closed: 24 };
const client = { id: 7, name: "Lake Works" };

beforeEach(() => {
  vi.mocked(api.fetchClients).mockResolvedValue({ items: [client] });
  vi.mocked(api.fetchClientMetrics).mockResolvedValue({
    items: [
      {
        ...client,
        active_transactions: 3,
        completed_transactions: 2,
        total_revenue: 0,
        value_by_currency: [],
      },
    ],
  });
  vi.mocked(api.fetchTransactionYears).mockResolvedValue({ items: [{ year: 2026, count: 105 }], total: 105 });
  vi.mocked(api.getBulkTransactionSuppliers).mockResolvedValue({ items: [] });
  vi.mocked(api.fetchTransactions).mockResolvedValue({
    items: [
      {
        id: 18,
        client_id: 7,
        item_description: "Rotor",
        date_received: "2026-12-11",
        rfq_number: "R18",
        client_quote_currency: "EUR",
        client_quote_amount: 250,
        supplier_po_amount: 125,
      },
    ],
    page: 1,
    size: 50,
    total: 105,
    counts: totals,
  });
  vi.mocked(api.fetchTransactionSummary).mockResolvedValue({
    active_count: 3,
    total_count: 5,
    transit_count: 1,
    approval_count: 1,
    shipments: [{ id: 3, client: "Lake Works", description: "Shaft", date: "2026-12-19" }],
    approvals: [{ id: 4, client: "Lake Works", description: "Bearings", date: null }],
    total_revenue: 350,
    value_by_currency: [
      { amount: 100, ordered: 100, currency: "USD" },
      { amount: 250, ordered: 0, currency: "EUR" },
    ],
  });
});

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <TransactionWorkspace mode={path.startsWith("/transactions") ? "all" : "recent"} onCreate={vi.fn()} />
    </MemoryRouter>
  );
}

it("keeps the summary, queue links and recent transactions scoped to the selected client", async () => {
  open("/");
  fireEvent.click(await screen.findByRole("button", { name: /Lake Works/ }));
  const cards = await screen.findByRole("region", { name: "Transaction summary" });
  expect(api.fetchTransactionSummary).toHaveBeenLastCalledWith(7);
  expect(api.fetchTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ client_id: 7, size: 12 }));
  expect(within(cards).getByText("$100.00")).toBeTruthy();
  expect(within(cards).getByText("€250.00")).toBeTruthy();
  expect(within(cards).queryByText("$350.00")).toBeNull();
  expect(screen.getByRole("link", { name: "View all shipments" }).getAttribute("href")).toBe(
    "/transactions?client_id=7&scope=transit"
  );
  fireEvent.click(screen.getByRole("button", { name: /Approvals/ }));
  expect(screen.getByRole("link", { name: /Bearings/ }).getAttribute("href")).toBe("/transactions/4");
});

it("uses server counts beyond page one, keeps search and sort, and never subtracts unlike currencies", async () => {
  open("/transactions");
  const transit = await screen.findByRole("button", { name: /In transit 16/ });
  fireEvent.click(transit);
  await waitFor(() =>
    expect(api.fetchTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ scope: "transit" }))
  );
  fireEvent.change(screen.getByRole("searchbox", { name: "Search transactions or RFQs" }), {
    target: { value: "R18" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Client value" }));
  await waitFor(() =>
    expect(api.fetchTransactions).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: "transit", q: "R18", sort: "amount" })
    )
  );
  fireEvent.click(screen.getByRole("button", { name: "Financials" }));
  const row = (await screen.findByText("Rotor")).closest("tr")!;
  expect(row.textContent).toContain("€250.00");
  expect(row.textContent).toContain("$125.00");
  expect(row.textContent).not.toContain("50.0%");
  expect(within(row).getByRole("button", { name: "Actions for transaction 18" })).toBeTruthy();
});
