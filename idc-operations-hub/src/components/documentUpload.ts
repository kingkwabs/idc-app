import { uploadDocument, type DocumentCategory, type DocumentUploadPolicy } from "../lib/api";
import { formatBytes } from "../lib/documents";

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

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" && reader.result.split(",")[1];
      if (content) resolve(content);
      else reject(new Error("The selected file could not be read."));
    };
    reader.onerror = () => reject(new Error("The selected file could not be read."));
    reader.readAsDataURL(file);
  });
}

export async function attachDocument(
  transactionId: number,
  policy: DocumentUploadPolicy,
  category: DocumentCategory,
  file: File,
  reference?: string
) {
  const { selectedFormat, error } = documentSelection(policy, category, file);
  if (error || !selectedFormat) throw new Error(error || "Unsupported document format.");
  await uploadDocument(transactionId, {
    category,
    name: file.name,
    mime_type: selectedFormat.mime_type,
    content_base64: await readFileAsBase64(file),
    ...(reference && { po_number: reference }),
  });
}
