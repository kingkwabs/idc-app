import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ProgressTracker } from "./ProgressTracker";

it.each([["on-hold", "On Hold"], ["cancelled", "Cancelled"]])(
  "keeps %s out of the ordinary RFQ workflow",
  (status, label) => {
    render(<ProgressTracker status={status} onStepAdvance={vi.fn()} />);
    expect(screen.getByText(label)).toBeTruthy();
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
