import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import {
  ApiError,
  createClient,
  createTransaction,
  fetchClients,
  fetchDocumentUploadPolicy,
  uploadDocument,
} from "../lib/api";
import { CreateTransactionModal } from "./CreateTransactionModal";
import { CreateSupplierModal } from "./CreateSupplierModal";
import { SupplierForm } from "./SupplierForm";

vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  createClient: vi.fn(),
  createTransaction: vi.fn(),
  fetchClients: vi.fn(),
  fetchDocumentUploadPolicy: vi.fn(),
  uploadDocument: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchClients).mockResolvedValue({ items: [] });
  vi.mocked(fetchDocumentUploadPolicy).mockResolvedValue({
    max_bytes: 8 * 1024 * 1024,
    formats: [{ mime_type: "application/pdf", suffixes: [".pdf"], categories: ["rfq"] }],
  });
  vi.mocked(createClient).mockResolvedValue({ id: 12, name: "New Ltd" });
  vi.mocked(createTransaction).mockResolvedValue({ id: 28, client_id: 12 });
  vi.mocked(uploadDocument).mockResolvedValue({ id: 50 });
});

async function fillDraft(attach = true) {
  const user = userEvent.setup();
  const onSubmit = vi.fn();
  render(<CreateTransactionModal isOpen onSubmit={onSubmit} onClose={vi.fn()} />);
  if (attach) {
    const file = await screen.findByLabelText<HTMLInputElement>("RFQ document");
    await user.upload(file, new File(["%PDF"], "request.pdf", { type: "application/pdf" }));
  } else {
    await screen.findByText(/Attachment settings unavailable/);
    expect(screen.queryByLabelText("RFQ document")).toBeNull();
  }
  fireEvent.change(screen.getByRole("textbox", { name: /Description/ }), { target: { value: "Seal kit" } });
  await user.click(screen.getByRole("button", { name: "Today" }));
  await user.click(screen.getByRole("button", { name: "Add client" }));
  fireEvent.change(screen.getByRole("textbox", { name: /Company name/ }), { target: { value: "New   Ltd" } });
  await user.click(screen.getByRole("button", { name: "Create client" }));
  await screen.findByText("New Ltd");
  await user.click(screen.getByRole("button", { name: "Create transaction" }));
  return { user, onSubmit };
}

it("adds a client inline and uses the saved client, draft and server-approved file on the new transaction", async () => {
  const { onSubmit } = await fillDraft();
  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ createdId: 28 }));
  expect(createClient).toHaveBeenCalledWith({
    name: "New Ltd",
    email: null,
    phone: null,
    address: null,
    contact_name: null,
    notes: null,
  });
  expect(createTransaction).toHaveBeenCalledWith({
    client_id: 12,
    item_description: "Seal kit",
    date_received: new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" }).format(new Date()),
  });
  expect(uploadDocument).toHaveBeenCalledWith(28, {
    category: "rfq",
    name: "request.pdf",
    mime_type: "application/pdf",
    content_base64: btoa("%PDF"),
  });
});

it("keeps a failed attachment actionable without offering to create a second transaction", async () => {
  vi.mocked(uploadDocument).mockRejectedValue(new Error("Upload failed"));
  const { user, onSubmit } = await fillDraft();
  expect((await screen.findByRole("alert")).textContent).toMatch(/#28 was created.*request.pdf.*Check Documents/);
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Create transaction" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Open transaction" }));
  expect(createTransaction).toHaveBeenCalledOnce();
  expect(onSubmit).toHaveBeenCalledWith({ createdId: 28 });
});

it("allows creating the RFQ without a file when upload settings fail to load", async () => {
  vi.mocked(fetchDocumentUploadPolicy).mockRejectedValue(new Error("Unavailable"));
  const { onSubmit } = await fillDraft(false);
  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ createdId: 28 }));
  expect(uploadDocument).not.toHaveBeenCalled();
});

it("validates the supplier website and keeps the selected category", async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn();
  render(<CreateSupplierModal isOpen onClose={vi.fn()} onSubmit={onSubmit} />);
  fireEvent.change(screen.getByRole("textbox", { name: /Company name/ }), { target: { value: "Parts" } });
  await user.selectOptions(screen.getByLabelText("Category"), "OEM parts");
  const website = screen.getByLabelText("Website");
  fireEvent.change(website, { target: { value: "supplier" } });
  await user.click(screen.getByRole("button", { name: "Create supplier" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(onSubmit).not.toHaveBeenCalled();
  fireEvent.change(website, { target: { value: "https://supplier.test" } });
  await user.click(screen.getByRole("button", { name: "Create supplier" }));
  expect(onSubmit).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Parts", category: "OEM parts", website: "https://supplier.test" })
  );
});

it("keeps the supplier draft and returns focus to a duplicate name", async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn().mockRejectedValue(new ApiError(409, { error: "supplier_exists" }));
  const onClose = vi.fn();
  render(<CreateSupplierModal isOpen onClose={onClose} onSubmit={onSubmit} />);
  const input = screen.getByRole("textbox", { name: /Company name/ });
  fireEvent.change(input, { target: { value: "Parts" } });
  await user.click(screen.getByRole("button", { name: "Create supplier" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/already exists/);
  expect(document.activeElement).toBe(input);
  expect(screen.getByDisplayValue("Parts")).toBe(input);
  expect(onClose).not.toHaveBeenCalled();
});

it("retains existing supplier categories outside the current list when editing", async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn();
  render(
    <SupplierForm
      mode="edit"
      initialSupplier={{ id: 3, name: "Parts", category: "Legacy category" }}
      onCancel={vi.fn()}
      onSubmit={onSubmit}
    />
  );
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ category: "Legacy category" }));
});
