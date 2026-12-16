import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ProgressTracker } from "./ProgressTracker";

it.each([
  ["on-hold", "On Hold"],
  ["cancelled", "Cancelled"],
  ["Awaiting payment", "Awaiting payment"],
  ["Unpaid", "Unpaid"],
  ["Delivery delayed", "Delivery delayed"],
])(
  "keeps %s out of the ordinary RFQ workflow",
  (status, label) => {
    render(<ProgressTracker status={status} onStepAdvance={vi.fn()} />);
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText(/select Change status/)).toBeTruthy();
    expect(screen.queryByText("RFQ from Client")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  },
);

it("uses the saved stage after confirmation and only advances on request", async () => {
  const user = userEvent.setup();
  const advance = vi.fn();
  const { rerender } = render(<ProgressTracker status={null} onStepAdvance={advance} />);
  expect(screen.getByRole("button", { name: "Move to Send RFQs to Suppliers" })).toBeTruthy();
  rerender(<ProgressTracker status="shipment-clearance-delivery" onStepAdvance={advance} />);
  expect(advance).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Move to Delivery Docs Submitted" }));
  expect(advance).toHaveBeenCalledOnce();
  rerender(<ProgressTracker status="delivery-docs-submitted" onStepAdvance={advance} />);
  expect(screen.getByRole("button", { name: "Move to Payment Received" })).toBeTruthy();
});

it.each([
  ["delivery-docs-submitted", "Payment Received", "client payment"],
  ["payment-received", "Loans Cleared", "bank loans"],
])("guards both controls when advancing from %s", async (status, label, subject) => {
  const user = userEvent.setup();
  const advance = vi.fn();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<ProgressTracker status={status} onStepAdvance={advance} />);
  await user.click(screen.getByRole("button", { name: `Move to ${label}` }));
  await user.click(screen.getByRole("button", { name: `Move workflow to ${label}` }));
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining(subject));
  expect(advance).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await user.click(screen.getByRole("button", { name: `Move to ${label}` }));
  expect(advance).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: `Move to ${label}` })).toBeTruthy();
});

it("disables both advance controls during other saves", () => {
  render(<ProgressTracker status="rfq-from-client" disabled onStepAdvance={vi.fn()} />);
  const buttons = screen.getAllByRole("button");
  expect(buttons).toHaveLength(2);
  for (const button of buttons) expect(button.hasAttribute("disabled")).toBe(true);
});
