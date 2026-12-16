import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { fetchClientOverview, fetchSupplierOverview, updateClient, type ClientOverview } from "../lib/api";
import { ClientDetailPage } from "./ClientDetailPage";
import { ClientsTable } from "./ClientsTable";
import { SupplierDetailPage } from "./SupplierDetailPage";

vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  fetchClientOverview: vi.fn(),
  fetchSupplierOverview: vi.fn(),
  updateClient: vi.fn(),
}));

const clientOverview: ClientOverview = {
  client: { id: 7, name: "Lake Works", notes: "Call after noon." },
  summary: {
    transactions: 2,
    active_transactions: 1,
    completed_transactions: 1,
    value_by_currency: [
      { amount: 130, currency: "EUR" },
      { amount: 200, currency: "USD" },
    ],
  },
  items: [
    {
      transaction_id: 2,
      item_description: "Valve",
      rfq_number: "R02",
      amount: 130,
      currency: "EUR",
      date_received: "2026-12-01",
      status: "loans-cleared",
    },
    {
      transaction_id: 1,
      item_description: "Gasket",
      rfq_number: "R01",
      amount: 200,
      currency: "USD",
      date_received: "2026-11-25",
      status: "on-hold",
    },
  ],
};

function TransactionReturn() {
  const { state } = useLocation();
  return (
    <p>
      {state.transactionReturnTo} · {state.transactionBackLabel}
    </p>
  );
}

function openRecord(path = "/clients/7") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/clients/:id" element={<ClientDetailPage />} />
        <Route path="/suppliers/:id" element={<SupplierDetailPage />} />
        <Route path="/transactions/:id" element={<TransactionReturn />} />
      </Routes>
    </MemoryRouter>,
  );
}

it("filters a company register by both name and activity without changing profile links", () => {
  const metric = { total_revenue: 0, completed_transactions: 0, value_by_currency: [] };
  render(
    <MemoryRouter>
      <ClientsTable
        loading={false}
        error={null}
        clients={[
          { ...metric, id: 7, name: "Lake Works", active_transactions: 1 },
          { ...metric, id: 9, name: "Lake Holdings", active_transactions: 0 },
        ]}
      />
    </MemoryRouter>,
  );
  const register = within(screen.getByRole("region", { name: "Client register" }));
  fireEvent.change(register.getByRole("searchbox"), { target: { value: "  LAKE " } });
  fireEvent.change(register.getByRole("combobox"), { target: { value: "No active work" } });
  expect(register.queryByRole("link", { name: "Lake Works" })).toBeNull();
  expect(register.getByRole("link", { name: "Lake Holdings" }).getAttribute("href")).toBe("/clients/9");
  fireEvent.change(register.getByRole("searchbox"), { target: { value: "Works" } });
  expect(register.getByText("No matching clients.")).toBeTruthy();
});

it("keeps client currencies separate and returns from transactions to the client profile", async () => {
  vi.mocked(fetchClientOverview).mockResolvedValueOnce(clientOverview);
  openRecord();
  const summary = within(await screen.findByRole("region", { name: "Client activity summary" }));
  expect(summary.getByRole("link", { name: /Valve.*€130/ })).toBeTruthy();
  expect(summary.queryByRole("link", { name: /Gasket/ })).toBeNull();
  fireEvent.change(summary.getByRole("combobox", { name: "Chart currency" }), { target: { value: "USD" } });
  expect(summary.getByRole("link", { name: /Gasket.*200/ })).toBeTruthy();
  expect(summary.queryByRole("link", { name: /Valve/ })).toBeNull();
  const history = within(screen.getByRole("region", { name: "Transaction history" }));
  fireEvent.change(history.getByRole("combobox"), { target: { value: "Completed" } });
  expect(history.queryByText("Gasket")).toBeNull();
  fireEvent.click(history.getByRole("link", { name: "Open transaction for Valve" }));
  expect(screen.getByText("/clients/7 · Lake Works")).toBeTruthy();
});

it("retries a failed profile, preserves notes and refreshes the profile after edits", async () => {
  vi.mocked(fetchClientOverview)
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(clientOverview);
  vi.mocked(updateClient).mockResolvedValueOnce({ ...clientOverview.client, name: "Lake Manufacturing" });
  openRecord();
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  fireEvent.click(await screen.findByRole("button", { name: "Edit client" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByDisplayValue("Call after noon.")).toBeTruthy();
  fireEvent.change(dialog.getByDisplayValue("Lake Works"), { target: { value: "Lake Manufacturing" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("heading", { name: "Lake Manufacturing" })).toBeTruthy();
  expect(updateClient).toHaveBeenCalledWith(
    7,
    expect.objectContaining({ name: "Lake Manufacturing", notes: "Call after noon." }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows all quote revisions, leads and notes, selecting the latest quote by timestamp", async () => {
  vi.mocked(fetchSupplierOverview).mockResolvedValueOnce({
    supplier: { id: 5, name: "River Supply", website: "https://example.com" },
    summary: { sourcing_records: 1, active_transactions: 1, quotes: 2 },
    items: [
      {
        transaction_id: 4,
        client_id: 7,
        client_name: "Lake Works",
        rfq_number: "R13",
        item_description: "Cable",
        quotes: [
          {
            id: 10,
            created_at: "2026-12-01T11:15:00-05:00",
            amount: 43,
            currency: "GBP",
            lead_time_days: 10,
            notes: "Excludes freight",
          },
          {
            id: 11,
            created_at: "2026-12-01T13:00:00-05:00",
            amount: 60,
            currency: "GBP",
            lead_time_days: 3,
            notes: "Includes freight",
          },
        ],
      },
    ],
  });
  openRecord("/suppliers/5");
  const summary = within(await screen.findByRole("region", { name: "Supplier activity summary" }));
  expect(summary.getAllByText("£60.00").length).toBeGreaterThan(0);
  expect(summary.queryByText("£43.00")).toBeNull();
  expect(screen.getByRole("link", { name: "Visit website" }).getAttribute("href")).toBe(
    "https://example.com/",
  );
  const history = within(screen.getByRole("region", { name: "Products and quotations" }));
  expect(history.getByText(/10 day lead time/)).toBeTruthy();
  expect(history.getByText("Excludes freight")).toBeTruthy();
  expect(history.getByText("Includes freight")).toBeTruthy();
  fireEvent.click(history.getByRole("link", { name: "Open transaction for Cable" }));
  expect(screen.getByText("/suppliers/5 · River Supply")).toBeTruthy();
});
