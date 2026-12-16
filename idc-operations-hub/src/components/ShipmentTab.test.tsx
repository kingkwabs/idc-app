import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";

import { API_BASE, getShipment, upsertShipment, type ShipmentDetails } from "../lib/api";
import { ShipmentTab } from "./ShipmentTab";

vi.mock("../lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/api")>(),
  getShipment: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const shipment: ShipmentDetails = {
  tracking_number: "TN-82",
  lead_time_days: 0,
  shipped_date: "2026-12-10",
  eta_date: "2026-12-15",
};

const load = vi.mocked(getShipment);
const save = vi.fn<(changes: Partial<ShipmentDetails>) => Promise<ShipmentDetails>>();
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  load.mockReset().mockResolvedValue(shipment);
  save.mockReset();
  vi.mocked(toast.success).mockClear();
});

function openShipment(status = "shipment-clearance-delivery", locked = false) {
  const user = userEvent.setup();
  render(<ShipmentTab transactionId={7} status={status} locked={locked} onSave={save} />);
  return user;
}

it.each([
  ["rfq-from-client", "Confirm shipment"],
  ["payment-received", "Save shipment details"],
  ["Payment Received", "Save shipment details"],
])("saves the first shipment at %s without sending blank optional fields", async (status, action) => {
  load.mockResolvedValueOnce({});
  save.mockResolvedValueOnce({ ...shipment, shipped_date: null, eta_date: null });
  const user = openShipment(status);
  await screen.findByRole("button", { name: action });
  expect(load.mock.calls[0][0]).toBe(7);

  await user.type(field("Tracking number"), "TN-82");
  await user.type(field("Lead time"), "0");
  await user.click(button(action));

  await screen.findByRole("button", { name: "Edit shipment" });
  expect(save.mock.calls).toStrictEqual([[{ tracking_number: "TN-82", lead_time_days: 0 }]]);
  expect(screen.getByText("TN-82")).toBeTruthy();
  expect(screen.getByText("0 days")).toBeTruthy();
});

it("shows saved values, prefills the editor and discards cancelled changes", async () => {
  const user = openShipment();
  await screen.findByText("TN-82");
  expect(screen.getByText("0 days")).toBeTruthy();
  expect(screen.getByText("Dec 10, 2026")).toBeTruthy();
  expect(screen.getByText("Dec 15, 2026")).toBeTruthy();

  await user.click(button("Edit shipment"));
  expect(field("Tracking number").value).toBe("TN-82");
  expect(field("Lead time").value).toBe("0");
  expect(field("Shipped date").value).toBe("2026-12-10");
  expect(field("Estimated arrival").value).toBe("2026-12-15");
  await user.clear(field("Tracking number"));
  await user.click(button("Cancel"));

  expect(screen.getByText("TN-82")).toBeTruthy();
  await user.click(button("Edit shipment"));
  expect(field("Tracking number").value).toBe("TN-82");
  expect(save).not.toHaveBeenCalled();
});

it("corrects details without asking to advance a manually reset workflow", async () => {
  const user = openShipment("commercial-arrangements");
  await user.click(await screen.findByRole("button", { name: "Edit shipment" }));
  expect(button("Save changes")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Confirm shipment" })).toBeNull();
});

it("sends only changes, including explicit clears, and displays the returned record", async () => {
  save.mockResolvedValueOnce({
    ...shipment, tracking_number: "TN-90", lead_time_days: null, eta_date: null,
    shipped_date: "2026-12-11",
  });
  const user = openShipment("delivery-docs-submitted");
  await user.click(await screen.findByRole("button", { name: "Edit shipment" }));
  await user.clear(field("Tracking number"));
  await user.type(field("Tracking number"), "TN-90");
  await user.clear(field("Lead time"));
  await user.clear(field("Estimated arrival"));
  await user.click(button("Save changes"));

  await screen.findByText("TN-90");
  expect(save.mock.calls).toStrictEqual([[{
    tracking_number: "TN-90", lead_time_days: null, eta_date: null,
  }]]);
  expect(screen.getByText("Dec 11, 2026")).toBeTruthy();
  expect(screen.queryByText("Dec 15, 2026")).toBeNull();
  expect(screen.queryByText("0 days")).toBeNull();
});

it.each([
  ["missing write route", 404, "Not found"],
  ["legacy response", 200, { ok: true, status: "payment-received" }],
  ["incomplete result", 200, { ok: true, status: "payment-received", shipment: {} }],
  ["empty result", 204, undefined],
] as const)("preserves the draft on %s without retrying the legacy write", async (_scenario, status, body) => {
  const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status }));
  save.mockImplementation(async changes => (await upsertShipment(7, changes)).shipment);
  const user = openShipment("payment-received");
  await user.click(await screen.findByRole("button", { name: "Edit shipment" }));
  await user.type(field("Tracking number"), "-draft");
  await user.click(button("Save changes"));

  expect((await screen.findByRole("alert")).textContent).toMatch(/refresh this page/i);
  expect(field("Tracking number").value).toBe("TN-82-draft");
  expect(field("Tracking number").readOnly).toBe(true);
  expect(button("Save changes").hasAttribute("disabled")).toBe(true);
  expect(toast.success).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(`${API_BASE}/api/transactions/7/shipment/details`, expect.objectContaining({
    method: "PUT", redirect: "error", body: JSON.stringify({ tracking_number: "TN-82-draft" }),
  }));
});

it("accepts the new shipment write response even when status is null", async () => {
  const result = { ok: true, status: null, shipment };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(result));
  await expect(upsertShipment(7, { tracking_number: "TN-82" })).resolves.toEqual(result);
});

it.each(["on-hold", "cancelled", "On hold pending approval"])("keeps the saved shipment read-only when %s", async (status) => {
  openShipment(status, true);
  await screen.findByText("TN-82");
  expect(screen.getByText("Dec 10, 2026")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /edit shipment|confirm shipment|save/i })).toBeNull();
  expect(screen.queryByLabelText("Tracking number")).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it("retries a failed load without offering to overwrite an unseen shipment", async () => {
  load.mockRejectedValueOnce(new Error("Could not load shipment"));
  const user = openShipment();
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(screen.queryByLabelText("Tracking number")).toBeNull();
  await user.click(retry);

  await screen.findByText("TN-82");
  expect(load).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it("keeps a failed confirmation editable and only shows saved details after retry succeeds", async () => {
  load.mockResolvedValueOnce({});
  save.mockRejectedValueOnce(new Error("Could not save shipment"))
    .mockResolvedValueOnce({ ...shipment, lead_time_days: null, shipped_date: null, eta_date: null });
  const user = openShipment("rfq-from-client");
  await user.type(await screen.findByLabelText("Tracking number"), "TN-82");
  await user.click(button("Confirm shipment"));

  await screen.findByRole("alert");
  expect(field("Tracking number").value).toBe("TN-82");
  expect(toast.success).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Edit shipment" })).toBeNull();
  await user.click(button("Confirm shipment"));

  await screen.findByText("TN-82");
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1]).toStrictEqual(save.mock.calls[0]);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("discards an open draft when switching transactions and never shows the previous shipment", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<ShipmentTab transactionId={7} onSave={save} />);
  await user.click(await screen.findByRole("button", { name: "Edit shipment" }));
  await user.type(field("Tracking number"), "-draft");
  load.mockResolvedValueOnce({});
  rerender(<ShipmentTab transactionId={8} onSave={save} />);
  expect(load.mock.calls[0][1]?.aborted).toBe(true);
  expect(screen.queryByDisplayValue("TN-82-draft")).toBeNull();
  await screen.findByRole("button", { name: "Confirm shipment" });
  expect(field("Tracking number").value).toBe("");
  expect(save).not.toHaveBeenCalled();
});

it("blocks edits while another transaction action is in progress", async () => {
  const user = userEvent.setup();
  render(<ShipmentTab transactionId={7} disabled onSave={save} />);
  const edit = await screen.findByRole("button", { name: "Edit shipment" });
  expect(edit.hasAttribute("disabled")).toBe(true);
  await user.click(edit);
  expect(screen.queryByLabelText("Tracking number")).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it("keeps an earlier ETA out of the request and reports concurrent date conflicts", async () => {
  save.mockRejectedValueOnce(new Error("eta_before_shipped_date"));
  const user = openShipment();
  await user.click(await screen.findByRole("button", { name: "Edit shipment" }));
  await user.clear(field("Estimated arrival"));
  await user.type(field("Estimated arrival"), "2026-12-09");
  await user.click(button("Save changes"));
  expect(save).not.toHaveBeenCalled();
  await user.clear(field("Estimated arrival"));
  await user.type(field("Estimated arrival"), "2026-12-16");
  await user.click(button("Save changes"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/saved shipment dates changed/);
  expect(field("Estimated arrival").value).toBe("2026-12-16");
  expect(save.mock.calls).toStrictEqual([[{ eta_date: "2026-12-16" }]]);
});

it("uses the server decision when a historic hold was released", async () => {
  openShipment("Hold released", false);
  expect(await screen.findByRole("button", { name: "Edit shipment" })).toBeTruthy();
});
