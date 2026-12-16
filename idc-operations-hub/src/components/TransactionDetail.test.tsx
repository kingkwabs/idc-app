import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { fetchTransaction, type TransactionOut } from "../lib/api";
import { TransactionDetail } from "./TransactionDetail";

vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: { role: "admin" } }) }));
vi.mock("../lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/api")>(),
  fetchTransaction: vi.fn(),
  fetchClients: async () => ({ items: [] }),
  listActivity: async () => ({ items: [] }),
  listDocuments: async () => ({ items: [] }),
}));

const cases: [string, Partial<TransactionOut>, boolean][] = [
  ["ordinary transaction", { deletion_protected: false }, true],
  ["saved attempt only", { deletion_protected: true }, false],
  ["older response without flag", {}, false],
  ["older response with invoice number", { quickbooks_invoice_number: "INV-LEGACY" }, false],
  ["contradictory number", { deletion_protected: false, quickbooks_invoice_number: "INV-LEGACY" }, false],
  ["contradictory status", { deletion_protected: false, quickbooks_invoice_status: "unknown" }, false],
];

it.each(cases)("checks admin deletion availability for %s", async (_label, fields, allowed) => {
  vi.mocked(fetchTransaction).mockResolvedValue({
    id: 12, client_id: 1, item_description: "Sample order", ...fields,
  });
  render(
    <MemoryRouter initialEntries={["/transactions/12"]}>
      <Routes>
        <Route path="/transactions/:id" element={<TransactionDetail onBack={vi.fn()} backLabel="Back" />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: "Sample order" });
  expect(Boolean(screen.queryByRole("button", { name: "Delete transaction" }))).toBe(allowed);
});
