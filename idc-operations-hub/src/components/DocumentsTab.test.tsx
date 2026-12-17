import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { listDocuments, uploadDocument, type DocumentUploadPolicy } from "../lib/api";
import { TransactionReportActions } from "../reports/TransactionReportActions";
import { DocumentsTab } from "./DocumentsTab";

vi.mock("../lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/api")>(),
  listDocuments: vi.fn(),
  uploadDocument: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const policy: DocumentUploadPolicy = {
  max_bytes: 8 * 1024 * 1024,
  formats: [
    { mime_type: "application/pdf", suffixes: [".pdf"], categories: ["other", "rfq", "invoice", "client-po", "supplier-po"] },
    { mime_type: "message/rfc822", suffixes: [".eml"], categories: ["other", "rfq"] },
  ],
};
const list = vi.mocked(listDocuments);
const upload = vi.mocked(uploadDocument);
const pdf = new File(["%PDF-1.7"], "order.pdf", { type: "application/pdf" });
const emailContent = "From: dispatch@example.test\r\nSubject: Dispatch\r\n\r\nShipped today.";
const email = new File([emailContent], "Dispatch.EML");
const fileInput = () => screen.getByLabelText<HTMLInputElement>("File");
const submitButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Upload document" });

function submitUpload() {
  // jsdom checks a private FileList for native validation, separate from userEvent.upload.
  const button = submitButton();
  expect(button.disabled).toBe(false);
  fireEvent.submit(button.form!);
}

beforeEach(() => {
  list.mockReset().mockResolvedValue({ items: [], upload_policy: policy });
  upload.mockReset().mockResolvedValue({ id: 9 });
});

async function openDocuments() {
  const user = userEvent.setup();
  const onDocumentsChanged = vi.fn();
  render(<DocumentsTab transactionId={42} onDocumentsChanged={onDocumentsChanged} />);
  const category = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Category" });
  return { user, category, onDocumentsChanged };
}

it("accepts a saved email as the first general document even when the browser reports no MIME type", async () => {
  const { user, category, onDocumentsChanged } = await openDocuments();
  expect(category.value).toBe("other");
  expect(screen.getByRole("option", { name: "General", selected: true })).toBeTruthy();
  expect(screen.queryByLabelText(/PO number|RFQ number/i)).toBeNull();
  list.mockResolvedValueOnce({
    items: [{
      id: 9, name: email.name, category: "other", mime_type: "message/rfc822",
      uploaded_at: "2026-12-15T09:00:00-05:00", size_bytes: email.size, has_content: true,
    }],
    upload_policy: policy,
  });

  await user.upload(fileInput(), email);
  submitUpload();

  await screen.findByRole("button", { name: `Actions for ${email.name}` });
  expect(upload.mock.calls).toStrictEqual([[42, {
    category: "other", name: email.name, mime_type: "message/rfc822", content_base64: btoa(emailContent),
  }]]);
  expect(onDocumentsChanged).toHaveBeenCalledWith("other", undefined);
  expect(fileInput().files?.length).toBe(0);
});

it("rechecks the selected email when changing to an incompatible category and back to RFQ", async () => {
  const { user, category } = await openDocuments();
  await user.upload(fileInput(), email);
  await user.selectOptions(category, "invoice");
  await screen.findByRole("alert");
  expect(submitButton().disabled).toBe(true);
  expect(upload).not.toHaveBeenCalled();

  await user.selectOptions(category, "rfq");
  expect(screen.queryByRole("alert")).toBeNull();
  submitUpload();
  await waitFor(() => expect(upload).toHaveBeenCalledWith(42, expect.objectContaining({
    category: "rfq", name: email.name, mime_type: "message/rfc822",
  })));
});

it.each(["other", "rfq", "invoice"])("uploads a PDF as %s without a reference", async (value) => {
  const { user, category } = await openDocuments();
  await user.selectOptions(category, value);
  expect(screen.queryByLabelText(/PO number|RFQ number/i)).toBeNull();
  expect(fileInput().accept.includes(".eml")).toBe(value !== "invoice");
  await user.upload(fileInput(), pdf);
  submitUpload();

  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  expect(upload.mock.calls[0]).toStrictEqual([42, {
    category: value, name: pdf.name, mime_type: pdf.type, content_base64: btoa("%PDF-1.7"),
  }]);
});

it.each([
  ["client-po", "Client PO number"],
  ["supplier-po", "Supplier PO number"],
])("requires a reference only for the selected %s and submits its trimmed value", async (value, label) => {
  const { user, category } = await openDocuments();
  await user.selectOptions(category, value);
  expect(fileInput().accept).not.toContain(".eml");
  await user.upload(fileInput(), pdf);
  const reference = screen.getByLabelText(label);
  await user.type(reference, "   ");
  expect(submitButton().disabled).toBe(true);
  expect(upload).not.toHaveBeenCalled();
  await user.type(reference, "PO-83 ");
  submitUpload();

  await waitFor(() => expect(upload).toHaveBeenCalledWith(42, expect.objectContaining({
    category: value, po_number: "PO-83",
  })));
});

it("discards stale PO numbers when switching between categories", async () => {
  const { user, category } = await openDocuments();
  await user.selectOptions(category, "client-po");
  await user.type(screen.getByLabelText("Client PO number"), "CLIENT-22");
  await user.selectOptions(category, "supplier-po");
  const supplierReference = screen.getByLabelText<HTMLInputElement>("Supplier PO number");
  expect(supplierReference.value).toBe("");
  await user.type(supplierReference, "SUP-71");
  await user.selectOptions(category, "other");
  expect(screen.queryByLabelText(/PO number/i)).toBeNull();
  await user.upload(fileInput(), pdf);
  submitUpload();

  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  expect(upload.mock.calls[0][1]).not.toHaveProperty("po_number");
});

it("preserves the file, category and PO number through a failed request and retry", async () => {
  upload.mockRejectedValueOnce(new Error("document_upload_rate_limited"));
  const { user, category, onDocumentsChanged } = await openDocuments();
  await user.selectOptions(category, "client-po");
  await user.type(screen.getByLabelText("Client PO number"), "PO-9");
  await user.upload(fileInput(), pdf);
  submitUpload();

  expect((await screen.findByRole("alert")).textContent).toMatch(/too many recent uploads/i);
  expect(onDocumentsChanged).not.toHaveBeenCalled();
  expect(category.value).toBe("client-po");
  expect(screen.getByLabelText<HTMLInputElement>("Client PO number").value).toBe("PO-9");
  expect(fileInput().files?.[0]).toBe(pdf);
  submitUpload();
  await waitFor(() => expect(onDocumentsChanged).toHaveBeenCalledWith("client-po", "PO-9"));
  expect(upload.mock.calls[1]).toStrictEqual(upload.mock.calls[0]);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("rejects a file over the server limit and accepts a replacement exactly at that limit", async () => {
  list.mockResolvedValueOnce({ items: [], upload_policy: { ...policy, max_bytes: pdf.size } });
  const { user } = await openDocuments();
  await user.upload(fileInput(), new File([pdf, "x"], "oversized.pdf", { type: pdf.type }));
  expect(submitButton().disabled).toBe(true);
  await screen.findByRole("alert");
  expect(upload).not.toHaveBeenCalled();

  await user.upload(fileInput(), pdf);
  submitUpload();
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  expect(upload.mock.calls[0][1].name).toBe(pdf.name);
});

it("retries a failed first load before allowing an upload", async () => {
  list.mockRejectedValueOnce(new Error("Could not load documents"));
  const user = userEvent.setup();
  render(<DocumentsTab transactionId={42} />);
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(screen.queryByLabelText("File")).toBeNull();

  await user.click(retry);
  await screen.findByLabelText("File");
  expect(list.mock.calls).toStrictEqual([[42], [42]]);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(upload).not.toHaveBeenCalled();
});

it("flags a zero-byte file before upload and clears the error when a valid file is chosen", async () => {
  const { user } = await openDocuments();
  await user.upload(fileInput(), new File([], "empty.pdf"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/empty/i);
  expect(submitButton().disabled).toBe(true);
  expect(upload).not.toHaveBeenCalled();

  await user.upload(fileInput(), pdf);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(submitButton().disabled).toBe(false);
});

it.each([true, false])("only offers a download when file content exists (%s)", async (has_content) => {
  list.mockResolvedValueOnce({
    items: [{ id: 1, category: "other", name: "old.pdf", uploaded_at: null, size_bytes: 20, has_content }],
    upload_policy: policy,
  });
  const { user } = await openDocuments();
  expect(Boolean(screen.queryByText("No file attached"))).toBe(!has_content);
  await user.click(screen.getByRole("button", { name: "Actions for old.pdf" }));
  expect(Boolean(screen.queryByRole("menuitem", { name: "Download" }))).toBe(has_content);
  expect(screen.getByRole("menuitem", { name: "Delete" })).toBeTruthy();
});

it("keeps reports disabled when leaving Documents during an upload", async () => {
  let complete!: (value: { id: number }) => void;
  upload.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const user = userEvent.setup();
  const { rerender } = render(<><TransactionReportActions transactionId={42} /><DocumentsTab transactionId={42} /></>);
  await user.upload(await screen.findByLabelText("File"), pdf);
  submitUpload();
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  rerender(<TransactionReportActions transactionId={42} />);
  const download = screen.getByRole<HTMLButtonElement>("button", { name: "Download PDF" });
  expect(download.disabled).toBe(true);
  complete({ id: 8 });
  await waitFor(() => expect(download.disabled).toBe(false));
});
