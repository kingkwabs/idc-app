import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import {
  fetchClients, fetchTransaction, getShipment, getTransactionSuppliers, listActivity, listDocuments,
  updateRefs, updateTransaction, type TransactionOut,
} from "../lib/api";
import { employee } from "../test/fixtures";
import { TransactionDetail } from "./TransactionDetail";

const auth = vi.hoisted(() => ({ role: "employee" }));
vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: { ...employee, role: auth.role } }) }));
vi.mock("../lib/api", async (original) => ({
  ...await original<typeof import("../lib/api")>(),
  fetchTransaction: vi.fn(), fetchClients: vi.fn(), getShipment: vi.fn(),
  getTransactionSuppliers: vi.fn(), listActivity: vi.fn(), listDocuments: vi.fn(),
  updateRefs: vi.fn(), updateTransaction: vi.fn(),
}));

const record: TransactionOut = {
  id: 42, client_id: 7, item_description: "Turbine seal", status: "rfq-from-client", rfq_number: "RFQ-42",
};

beforeEach(() => {
  auth.role = "employee";
  vi.mocked(fetchTransaction).mockResolvedValue(record);
  vi.mocked(fetchClients).mockResolvedValue({ items: [{ id: 7, name: "Example Client" }] });
  vi.mocked(getTransactionSuppliers).mockResolvedValue({ items: [{ id: 24, name: "Example Supplier" }] });
  vi.mocked(getShipment).mockResolvedValue({});
  vi.mocked(listActivity).mockResolvedValue({ items: [] });
  vi.mocked(listDocuments).mockResolvedValue({
    items: [],
    upload_policy: {
      max_bytes: 1024,
      formats: [{ mime_type: "application/pdf", suffixes: [".pdf"], categories: ["other"] }],
    },
  });
});

function openTransaction(state?: { transactionTab: string }) {
  const user = userEvent.setup();
  const back = vi.fn();
  render(
    <MemoryRouter initialEntries={[{ pathname: "/transactions/42", state }]}>
      <Routes>
        <Route path="/transactions/:id" element={<TransactionDetail onBack={back} backLabel="Transactions" />} />
      </Routes>
    </MemoryRouter>,
  );
  return { user, back };
}

const tab = (name: string) => screen.getByRole("tab", { name });
const button = (name: string) => screen.getByRole("button", { name });

it("opens a linked overview with reports, an editable order and the next workflow step", async () => {
  vi.mocked(updateRefs).mockResolvedValue({ ok: true });
  vi.mocked(updateTransaction).mockResolvedValue({ ...record, status: "rfqs-to-suppliers" });
  const { user, back } = openTransaction();
  expect((await screen.findByRole("link", { name: /Example Supplier/ })).getAttribute("href")).toBe("/suppliers/24");
  expect(screen.getByRole("link", { name: /Example Client/ }).getAttribute("href")).toBe("/clients/7");
  expect(tab("Overview").getAttribute("aria-selected")).toBe("true");
  expect(button("Preview report")).toBeTruthy();
  expect(button("Download PDF")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Delete transaction" })).toBeNull();

  await user.click(button("Move to Send RFQs to Suppliers"));
  await screen.findByRole("button", { name: "Move to Receive Quotations" });
  expect(updateTransaction).toHaveBeenCalledWith(42, expect.objectContaining({ status: "rfqs-to-suppliers" }));
  await user.click(button("Edit RFQ number"));
  const input = screen.getByLabelText("RFQ number");
  await user.clear(input);
  await user.type(input, "R-042");
  await user.click(button("Save reference"));
  await screen.findByText("R-042");
  expect(updateRefs).toHaveBeenCalledWith(42, { rfq_number: "R-042" });
  await user.click(button("Transactions"));
  expect(back).toHaveBeenCalledOnce();
});

it("opens the actual upload dialog once from Overview and keeps normal tab navigation independent", async () => {
  const { user } = openTransaction();
  await user.click(await screen.findByRole("button", { name: "Upload document" }));
  await screen.findByRole("dialog", { name: "Upload document" });
  await user.click(button("Cancel"));
  await user.click(tab("Overview"));
  await user.click(tab("Documents"));
  await waitFor(() => expect(button("Upload document").hasAttribute("disabled")).toBe(false));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(tab("Documents").getAttribute("aria-selected")).toBe("true");
});

it("lands on Documents after creation and supports keyboard navigation to Shipment and Activity", async () => {
  const { user } = openTransaction({ transactionTab: "documents" });
  const documents = await screen.findByRole("tab", { name: "Documents", selected: true });
  documents.focus();
  await user.keyboard("{ArrowRight}");
  await screen.findByRole("button", { name: "Confirm shipment" });
  expect(tab("Shipment")).toBe(document.activeElement);
  await user.keyboard("{End}");
  expect(tab("Activity")).toBe(document.activeElement);
  await screen.findByText("No activity recorded yet");
});

it("opens the shipment directly from a dashboard link", async () => {
  openTransaction({ transactionTab: "shipment" });
  await screen.findByRole("button", { name: "Confirm shipment" });
  expect(tab("Shipment").getAttribute("aria-selected")).toBe("true");
});

it.each([undefined, "pending", "succeeded", "unknown"] as const)("protects QuickBooks history for admins at status %s", async status => {
  auth.role = "admin";
  vi.mocked(fetchTransaction).mockResolvedValue({ ...record, quickbooks_invoice_status: status });
  openTransaction();
  await screen.findByRole("button", { name: "Download PDF" });
  expect(Boolean(screen.queryByRole("button", { name: "Delete transaction" }))).toBe(!status);
});

it.each([
  ["delivery-docs-submitted", "Payment Received"],
  ["payment-received", "Loans Cleared"],
])("does not advance past %s if confirmation is declined", async (status, next) => {
  vi.mocked(fetchTransaction).mockResolvedValue({ ...record, status });
  vi.mocked(updateTransaction).mockClear();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  try {
    const { user } = openTransaction();
    await user.click(await screen.findByRole("button", { name: `Move to ${next}` }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(updateTransaction).not.toHaveBeenCalled();
  } finally {
    confirm.mockRestore();
  }
});
