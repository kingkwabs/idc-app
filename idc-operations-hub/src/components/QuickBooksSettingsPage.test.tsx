import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { getQuickBooksStatus } from "../lib/api";
import { QuickBooksSettingsPage } from "./QuickBooksSettingsPage";

vi.mock("../lib/api", () => ({ getQuickBooksStatus: vi.fn() }));

it("clears stale controls during a pause and restores them after a successful refresh", async () => {
  const user = userEvent.setup();
  vi.mocked(getQuickBooksStatus)
    .mockResolvedValueOnce({ connected: true })
    .mockRejectedValueOnce(new Error("QuickBooks is temporarily paused."))
    .mockResolvedValueOnce({ connected: false });
  render(<MemoryRouter><QuickBooksSettingsPage userRole="admin" /></MemoryRouter>);
  await screen.findByRole("button", { name: "Disconnect and revoke" });
  await user.click(screen.getByRole("button", { name: "Refresh status" }));
  await screen.findByText("QuickBooks is temporarily paused.");
  expect(screen.queryByRole("button", { name: /disconnect|connect quickbooks/i })).toBeNull();
  expect(screen.queryByText("Not connected")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Refresh status" }));
  await screen.findByRole("button", { name: "Connect QuickBooks" });
});
