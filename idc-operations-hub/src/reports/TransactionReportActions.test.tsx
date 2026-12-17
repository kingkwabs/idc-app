import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { fetchTransactionReport, type TransactionReport } from "../lib/api";
import { describeReport } from "./transactionReport";
import { TransactionReportActions } from "./TransactionReportActions";
import { downloadReportPdf } from "./transactionReportPdf";

vi.mock("../lib/api", () => ({ fetchTransactionReport: vi.fn() }));
vi.mock("./transactionReportPdf", () => ({ downloadReportPdf: vi.fn() }));

const report: TransactionReport = {
  id: 42,
  generated_at: "2026-12-15T09:30:00-05:00",
  client_name: "North Inlet",
  item_description: "Valve assemblies",
  status: "on-hold",
  rfq_number: "RFQ-851",
  date_received: "2026-11-23",
  client_po_number: "C-248",
  supplier_po_number: "S-126",
  lead_time_days: 0,
  tracking_number: "TN-82",
  shipped_date: "2026-12-13",
  eta_date: "2026-12-18",
  has_invoice_id: true,
  document_count: 1,
  suppliers: ["Tidemark"],
  client_quote_currency: "USD",
  client_quote_amount: 1250,
  client_po_amount: 1200,
  supplier_po_amount: 800,
  associated_costs_total: 35.25,
  estimated_margin: 364.75,
  quickbooks_invoice_status: "succeeded",
  quickbooks_invoice_number: "INV-99",
  invoiced_at: "2026-12-14T20:15:00-05:00",
  quotes: [{ supplier_name: "Tidemark", amount: 680, currency: "GBP", lead_time_days: 1 }],
  costs: [{ description: "Freight", amount: 35.25, status: "due" }],
};

const fetchReport = vi.mocked(fetchTransactionReport);
const download = vi.mocked(downloadReportPdf);

beforeEach(() => {
  fetchReport.mockReset().mockResolvedValue(report);
  download.mockReset().mockResolvedValue(undefined);
});

it("preserves imported status text without inferring a payment or delivery", () => {
  for (const status of ["Partially paid", "Awaiting payment", "Delivery delayed", "Delivery Docs Submitted"]) {
    expect(describeReport({ ...report, status }).status).toBe(status);
  }
  expect(describeReport({ ...report, status: "payment-received" }).status).toBe("Payment Received");
});

it("keeps missing values distinct from recorded zeros and skips empty detail tables", () => {
  const view = describeReport({
    ...report, rfq_number: null, date_received: null, tracking_number: null, eta_date: null,
    client_quote_amount: 0, supplier_po_amount: null, estimated_margin: null,
    associated_costs_total: 0, document_count: 0, suppliers: [], quotes: [], costs: [],
    quickbooks_invoice_status: "unknown", quickbooks_invoice_number: null, invoiced_at: null,
  });
  const fields = Object.fromEntries(view.sections.flatMap(section => section.fields));

  expect(fields).toMatchObject({
    "RFQ number": "Not recorded",
    "RFQ received": "Not recorded",
    "Tracking number": "Not recorded",
    "Estimated arrival": "Not recorded",
    "Lead time": "0 days",
    "Client quote": "USD 0.00",
    "Supplier PO amount": "Not recorded",
    "Associated costs": "USD 0.00",
    "Estimated margin": "Unavailable",
  });
  expect(fields).not.toHaveProperty("QuickBooks invoice");
  expect(view.documents).toContain("0 documents");
  expect(view.tables).toHaveLength(0);
});

it("keeps client, supplier and quote currencies separate without inventing a margin", () => {
  const view = describeReport({ ...report, client_quote_currency: "EUR" });
  expect(Object.fromEntries(view.sections.flatMap(section => section.fields))).toMatchObject({
    "Client quote": "EUR 1,250.00",
    "Client PO amount": "1,200.00 (currency unconfirmed)",
    "Supplier PO amount": "USD 800.00",
    "Associated costs": "USD 35.25",
    "Estimated margin": "Unavailable",
  });
  expect(view.tables.flatMap(table => table.rows)).toContainEqual(["Tidemark", "1 day", "GBP 680.00"]);
});

it("prints and downloads the exact on-hold snapshot shown in the preview", async () => {
  const user = userEvent.setup();
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  render(<TransactionReportActions transactionId={42} />);
  expect(fetchReport).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Preview report" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByText("RFQ-851");
  expect(fetchReport).toHaveBeenCalledWith(42, expect.any(AbortSignal));
  for (const value of [
    "North Inlet", "Valve assemblies", "On Hold", "9:30 AM EST", "C-248", "S-126",
    "TN-82", "Dec 13, 2026", "Dec 18, 2026", "1 document", "GBP 680.00",
    "Freight", "USD 35.25", "USD 364.75", "INV-99", "8:15 PM EST",
  ]) {
    expect(dialog.textContent).toContain(value);
  }

  await user.click(within(dialog).getByRole("button", { name: "Print" }));
  expect(print).toHaveBeenCalledOnce();
  await user.click(within(dialog).getByRole("button", { name: "Download PDF" }));
  await waitFor(() => expect(download).toHaveBeenCalledWith(describeReport(report), expect.any(AbortSignal)));
  expect(fetchReport).toHaveBeenCalledOnce();
});

it("refreshes the saved data for a standalone download after closing a preview", async () => {
  const user = userEvent.setup();
  const updated = { ...report, tracking_number: "TN-90", status: "shipment-clearance-delivery" };
  fetchReport.mockResolvedValueOnce(report).mockResolvedValueOnce(updated);
  render(<TransactionReportActions transactionId={42} />);
  await user.click(screen.getByRole("button", { name: "Preview report" }));
  await screen.findByText("TN-82");
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Download PDF" }));
  await waitFor(() => expect(download).toHaveBeenCalledWith(describeReport(updated), expect.any(AbortSignal)));
  expect(fetchReport).toHaveBeenCalledTimes(2);
});

it("announces loading, prevents exporting an incomplete report, and retries a failed request", async () => {
  const user = userEvent.setup();
  let rejectRequest!: (error: Error) => void;
  fetchReport.mockReturnValueOnce(new Promise((_, reject) => { rejectRequest = reject; }));
  render(<TransactionReportActions transactionId={42} />);
  await user.click(screen.getByRole("button", { name: "Preview report" }));
  const preview = within(await screen.findByRole("dialog"));
  expect(preview.getByRole("status").textContent).toMatch(/loading/i);
  expect(preview.queryByRole("button", { name: "Download PDF" })).toBeNull();
  expect(preview.queryByRole("button", { name: "Print" })).toBeNull();

  rejectRequest(new Error("Request failed"));
  await preview.findByRole("alert");
  await user.click(preview.getByRole("button", { name: /try again/i }));
  await preview.findByText("RFQ-851");
  expect(preview.queryByRole("alert")).toBeNull();
  expect(fetchReport).toHaveBeenCalledTimes(2);
});

it("keeps the preview available to retry a failed PDF export without reloading data", async () => {
  const user = userEvent.setup();
  download.mockRejectedValueOnce(new Error("PDF failed"));
  render(<TransactionReportActions transactionId={42} />);
  await user.click(screen.getByRole("button", { name: "Preview report" }));
  const preview = within(await screen.findByRole("dialog"));
  await user.click(await preview.findByRole("button", { name: "Download PDF" }));
  await preview.findByRole("alert");
  expect(preview.getByText("RFQ-851")).toBeTruthy();

  await user.click(preview.getByRole("button", { name: "Download PDF" }));
  await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
  expect(preview.queryByRole("alert")).toBeNull();
  expect(fetchReport).toHaveBeenCalledOnce();
});

it("aborts a pending report request when the transaction page is unmounted", async () => {
  const user = userEvent.setup();
  fetchReport.mockReturnValueOnce(new Promise(() => {}));
  const { unmount } = render(<TransactionReportActions transactionId={42} />);
  await user.click(screen.getByRole("button", { name: "Download PDF" }));
  const [, signal] = fetchReport.mock.calls[0];
  expect(signal?.aborted).toBe(false);
  expect(screen.getByRole("button", { name: "Preview report" }).hasAttribute("disabled")).toBe(true);

  unmount();
  expect(signal?.aborted).toBe(true);
  expect(download).not.toHaveBeenCalled();
});

it("keeps a confirmed legacy invoice without exposing the saved ID", () => {
  const view = describeReport({
    ...report, quickbooks_invoice_status: null, quickbooks_invoice_number: null, invoiced_at: null,
  });
  expect(view.sections.flatMap(section => section.fields)).toContainEqual(["QuickBooks invoice", "Created"]);
});

it("keeps prices visible without an invoice and ignores unconfirmed references", () => {
  const fields = (changes: Partial<TransactionReport>) =>
    Object.fromEntries(describeReport({ ...report, ...changes }).sections.flatMap(section => section.fields));
  const prices = fields({
    has_invoice_id: false, quickbooks_invoice_status: null, quickbooks_invoice_number: null, invoiced_at: null,
  });
  expect(prices).not.toHaveProperty("QuickBooks invoice");
  expect(prices["Client quote"]).toBe("USD 1,250.00");
  expect(prices["Client PO amount"]).toBe("USD 1,200.00");
  expect(prices["Supplier PO amount"]).toBe("USD 800.00");
  expect(fields({ has_invoice_id: false })).not.toHaveProperty("QuickBooks invoice");
  for (const status of ["not_created", "pending", "failed", "unknown"] as const) {
    expect(fields({ quickbooks_invoice_status: status })).not.toHaveProperty("QuickBooks invoice");
  }
});

it("waits for concurrent saves on this transaction and releases after a failed write", async () => {
  const { trackTransactionWrite } = await import("../lib/transactionWrites");
  let finish!: () => void;
  const first = trackTransactionWrite(42, () => new Promise<void>(resolve => { finish = resolve; }));
  const second = trackTransactionWrite(42, async () => { throw new Error("rejected"); });
  const { rerender } = render(<TransactionReportActions transactionId={42} />);
  const unavailable = () => ["Preview report", "Download PDF"].map(name =>
    screen.getByRole<HTMLButtonElement>("button", { name }).disabled);
  expect(unavailable()).toEqual([true, true]);
  await expect(second).rejects.toThrow("rejected");
  expect(unavailable()).toEqual([true, true]);
  rerender(<TransactionReportActions transactionId={43} />);
  expect(unavailable()).toEqual([false, false]);
  rerender(<TransactionReportActions transactionId={42} />);
  expect(unavailable()).toEqual([true, true]);
  finish();
  await first;
  await waitFor(() => expect(unavailable()).toEqual([false, false]));
  expect(fetchReport).not.toHaveBeenCalled();
});
