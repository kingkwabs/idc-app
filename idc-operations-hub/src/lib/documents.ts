import type { DocumentCategory, DocumentUploadPolicy } from "./api";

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

export function documentSelection(policy: DocumentUploadPolicy, category: DocumentCategory, file: File | null) {
  const formats = policy.formats.filter((format) => format.categories.includes(category));
  const suffixes = formats.flatMap((format) => format.suffixes);
  const selectedFormat =
    file && formats.find((format) => format.suffixes.some((suffix) => file.name.toLowerCase().endsWith(suffix)));
  const sizeLimit = formatBytes(policy.max_bytes);
  const error = !file
    ? null
    : !selectedFormat
    ? "Choose a supported file for this category or change the category."
    : !file.size
    ? "This file is empty. Choose another file."
    : file.size > policy.max_bytes
    ? `Choose a file no larger than ${sizeLimit}.`
    : null;
  return { error, selectedFormat, suffixes, sizeLimit };
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" && reader.result.split(",")[1];
      if (content) resolve(content);
      else reject(new Error("invalid_document_encoding"));
    };
    reader.onerror = () => reject(new Error("invalid_document_encoding"));
    reader.onabort = reader.onerror;
    reader.readAsDataURL(file);
  });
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
  return Object.hasOwn(uploadErrors, message)
    ? uploadErrors[message]
    : "Upload failed. Check your connection and try again.";
}
