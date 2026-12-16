import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { ClientKPICards } from "./ClientKPICards";
import { ClientsTable } from "./ClientsTable";
import { KPICards } from "./KPICards";

vi.mock("../lib/api", () => ({
  fetchTransactionSummary: async () => ({ total_revenue: 30, active_count: 3, excluded_currency_count: 2 }),
}));

it("labels USD subtotals and exclusions on both registers and the dashboard", async () => {
  const clients = [
    { id: 1, name: "Mixed", active_transactions: 2, completed_transactions: 0, total_revenue: 10, excluded_currency_count: 2 },
    { id: 2, name: "Domestic", active_transactions: 1, completed_transactions: 0, total_revenue: 20, excluded_currency_count: 0 },
  ];
  render(<MemoryRouter>
    <KPICards />
    <ClientKPICards clients={clients} loading={false} />
    <ClientsTable clients={clients} loading={false} error={null} />
  </MemoryRouter>);
  await screen.findByRole("button", { name: /Recorded client value: \$30/ });
  expect(screen.getAllByText(/USD subtotal · 2 excluded/)).toHaveLength(3);
  expect(screen.queryByText(/0 excluded/)).toBeNull();
});
