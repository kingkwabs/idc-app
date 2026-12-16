import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { fetchTransaction } from "../lib/api";
import { TransactionDetail } from "./TransactionDetail";

vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: { role: "admin" } }) }));
vi.mock("../lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/api")>(),
  fetchTransaction: vi.fn(),
  fetchClients: async () => ({ items: [] }),
  listActivity: async () => ({ items: [] }),
  listDocuments: async () => ({ items: [] }),
}));

it.each([
  { number: "INV-LEGACY", allowed: false },
  { number: null, allowed: true },
])("sets admin deletion availability from invoice number alone ($number)", async ({ number, allowed }) => {
  vi.mocked(fetchTransaction).mockResolvedValue({
    id: 12, client_id: 1, item_description: "Sample order", quickbooks_invoice_number: number,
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
