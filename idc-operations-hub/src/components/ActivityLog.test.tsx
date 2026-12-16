import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { listActivity, type ActivityEntry } from "../lib/api";
import { ActivityLog } from "./ActivityLog";

vi.mock("../lib/api", () => ({ listActivity: vi.fn() }));

const baseActivity: ActivityEntry = {
  id: 1,
  action: "status_updated",
  details: "Pending to Delivered",
  created_at: "2026-12-15T09:00:00-05:00",
  source: "server",
  actor_employee_id: 7,
  actor_name: "Alex Operator (recorded name)",
};

it("distinguishes server events, employee notes, and unverified legacy history", async () => {
  vi.mocked(listActivity).mockResolvedValue({ items: [
    baseActivity,
    { ...baseActivity, id: 2, source: "user_note", action: "note", details: "Invoice created", actor_name: "Pat Finance" },
    { ...baseActivity, id: 3, source: "legacy", action: "invoice_created", details: "Historical import", actor_employee_id: null, actor_name: null },
  ] });
  render(<ActivityLog transactionId={42} />);

  const rows = await screen.findAllByRole("listitem");

  expect(within(rows[0]).getByText("Server event · Alex Operator (recorded name)")).toBeTruthy();
  expect(within(rows[0]).getByText(/9:00 AM EST/)).toBeTruthy();
  expect(within(rows[1]).getByText("Employee note · Pat Finance")).toBeTruthy();
  expect(within(rows[1]).queryByText(/Server event/)).toBeNull();
  expect(within(rows[2]).getByText("Legacy record · Actor unverified")).toBeTruthy();
  expect(listActivity).toHaveBeenCalledWith(42);
});

it("uses the employee identifier when a recorded name is unavailable", async () => {
  vi.mocked(listActivity).mockResolvedValue({ items: [{ ...baseActivity, actor_name: null }] });
  render(<ActivityLog transactionId={42} />);

  expect(await screen.findByText("Server event · Employee #7")).toBeTruthy();
});

it("does not present a legacy actor claim as verified provenance", async () => {
  vi.mocked(listActivity).mockResolvedValue({ items: [{ ...baseActivity, source: "legacy", actor_name: "Unverified admin" }] });
  render(<ActivityLog transactionId={42} />);

  expect(await screen.findByText("Legacy record · Actor unverified")).toBeTruthy();
  expect(screen.queryByText(/Unverified admin/)).toBeNull();
});
