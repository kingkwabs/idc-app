import { useId, useRef, useState, type FormEvent } from "react";
import { LoaderCircle, Upload } from "lucide-react";
import { toast } from "sonner";
import { trackTransactionWrite } from "../lib/transactionWrites";

import { uploadDocument, type DocumentCategory, type DocumentUploadPolicy } from "../lib/api";
import { documentCategories, documentSelection, getUploadError, readFileAsBase64 } from "../lib/documents";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

interface DocumentUploadFormProps {
  transactionId: number;
  policy: DocumentUploadPolicy;
  onUploaded: (category: DocumentCategory, poNumber?: string) => void;
}

export function DocumentUploadForm({ transactionId, policy, onUploaded }: DocumentUploadFormProps) {
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<DocumentCategory>("other");
  const [poNumber, setPoNumber] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsPO = category === "client-po" || category === "supplier-po";
  const reference = needsPO ? poNumber.trim() : undefined;
  const { selectedFormat, suffixes, sizeLimit, error: fileError } = documentSelection(policy, category, file);
  const ready = selectedFormat && !fileError && (!needsPO || reference);
  const problem = fileError || error;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;

    setBusy(true);
    setError(null);
    try {
      await trackTransactionWrite(transactionId, async () => uploadDocument(transactionId, {
        category,
        name: file.name,
        mime_type: selectedFormat.mime_type,
        content_base64: await readFileAsBase64(file),
        ...(reference && { po_number: reference }),
      }));
    } catch (uploadError) {
      setError(getUploadError(uploadError));
      return;
    } finally {
      setBusy(false);
    }

    toast.success(`${file.name} uploaded`);
    setCategory("other");
    setPoNumber("");
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
    onUploaded(category, reference);
  }

  return (
    <form
      onSubmit={submit}
      aria-labelledby={id}
      aria-busy={busy}
      className="overflow-hidden rounded-lg border bg-card shadow-[var(--shadow-card)]"
    >
      <div className="border-b bg-secondary px-5 py-4">
        <h3 id={id} className="text-base font-semibold text-foreground">Add a document</h3>
        <p id={id + "-description"} className="mt-0.5 text-sm text-muted-foreground">
          {needsPO
            ? `Uploading updates the ${documentCategories[category].label} number on this transaction.`
            : "Only purchase orders need a PO number. You can upload a general file first."}
        </p>
      </div>

      <div className="space-y-3 p-5">
        <fieldset disabled={busy} className="flex min-w-0 flex-wrap items-end gap-4">
          <div className="w-full space-y-2 sm:w-40">
            <Label htmlFor={id + "-category"}>Category</Label>
            <select
              id={id + "-category"}
              className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm shadow-[var(--shadow-control)] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-[var(--color-ring-soft)] disabled:opacity-60"
              value={category}
              aria-describedby={id + "-description"}
              onChange={(event) => {
                setCategory(event.target.value as DocumentCategory);
                setPoNumber("");
                setError(null);
              }}
            >
              {Object.entries(documentCategories).map(([key, item]) => (
                <option key={key} value={key}>{item.label}</option>
              ))}
            </select>
          </div>
          {needsPO && (
            <div className="w-full space-y-2 sm:w-44">
              <Label htmlFor={id + "-po"}>{documentCategories[category].label} number</Label>
              <Input
                id={id + "-po"}
                className="h-10"
                value={poNumber}
                autoComplete="off"
                required
                maxLength={160}
                onChange={(event) => {
                  setPoNumber(event.target.value);
                  setError(null);
                }}
              />
            </div>
          )}
          <div className="w-full min-w-0 space-y-2 sm:min-w-60 sm:flex-1">
            <Label htmlFor={id + "-file"}>File</Label>
            <Input
              id={id + "-file"}
              ref={fileInput}
              type="file"
              required
              accept={suffixes.join(",")}
              className="h-10 cursor-pointer overflow-hidden text-ellipsis py-1.5"
              aria-invalid={Boolean(fileError)}
              aria-describedby={id + "-help" + (problem ? " " + id + "-error" : "")}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError(null);
              }}
            />
          </div>
          <Button type="submit" disabled={busy || !ready} className="h-10 w-full sm:w-auto">
            {busy ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Upload aria-hidden />}
            {busy ? "Uploading…" : "Upload document"}
          </Button>
        </fieldset>
        <p id={id + "-help"} className="text-xs text-muted-foreground">
          {suffixes.map((suffix) => suffix === ".eml" ? "saved email (.eml)" : suffix.slice(1).toUpperCase()).join(", ")} · Up to {sizeLimit}
        </p>
        {problem && <p role="alert" id={id + "-error"} className="text-sm font-medium text-destructive">{problem}</p>}
      </div>
    </form>
  );
}
