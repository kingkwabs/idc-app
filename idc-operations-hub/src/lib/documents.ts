import type { DocumentCategory } from "./api";

export const documentCategories = {
  other: { label: "General", badge: "bg-secondary text-secondary-foreground" },
  rfq: { label: "RFQ", badge: "bg-secondary text-secondary-foreground" },
  invoice: { label: "Invoice", badge: "border-[var(--color-accent-border)] bg-accent text-accent-foreground" },
  "client-po": { label: "Client PO", badge: "bg-[var(--color-info-soft)] text-[var(--color-info)]" },
  "supplier-po": { label: "Supplier PO", badge: "bg-[var(--color-success-soft)] text-[var(--color-success)]" },
} satisfies Record<DocumentCategory, { label: string; badge: string }>;

export function formatBytes(bytes?: number | null): string {
  if (typeof bytes !== "number" || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Number((bytes / 1024).toFixed(1))} KB`;
  return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;
}

const uploadErrors: Record<string, string> = {
  document_too_large: "The file exceeds the upload limit. Choose a smaller file.",
  request_too_large: "The upload is too large. Choose a smaller file.",
  document_type_mismatch: "The file contents do not match the file type. Export the original file again.",
  unsupported_document_type: "Choose a supported file for this category.",
  document_name_too_long: "Shorten the file name to 255 characters or fewer.",
  invalid_document_encoding: "The file could not be read. Select it again.",
  document_upload_rate_limited: "Too many recent uploads. Wait a few minutes and try again.",
  transaction_document_limit_reached: "This transaction has reached its file limit. Contact an administrator.",
  transaction_document_storage_limit_reached: "This transaction has reached its storage limit. Try a smaller file.",
  document_storage_limit_reached: "Document storage is full. Contact an administrator.",
};

export function getUploadError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return uploadErrors[message] || "Upload failed. Check your connection and try again.";
}
