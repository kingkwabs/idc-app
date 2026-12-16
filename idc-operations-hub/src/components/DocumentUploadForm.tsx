import { useId, useState, type FormEvent } from "react";
import { FileText, Layers, Upload } from "lucide-react";
import { toast } from "sonner";
import type { DocumentCategory, DocumentUploadPolicy } from "../lib/api";
import { documentCategories, getUploadError } from "../lib/documents";
import { DocumentPicker } from "./DocumentPicker";
import { attachDocument, documentSelection } from "./documentUpload";
import { EntryActions, EntryDialog, EntryField } from "./EntryDialog";
import { Input } from "./ui/input";

interface DocumentUploadFormProps {
  transactionId: number;
  policy: DocumentUploadPolicy;
  onUploaded: (category: DocumentCategory, poNumber?: string) => void;
  onClose: () => void;
}

export function DocumentUploadForm({ transactionId, policy, onUploaded, onClose }: DocumentUploadFormProps) {
  const id = useId();
  const [category, setCategory] = useState<DocumentCategory>("other");
  const [poNumber, setPoNumber] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsPO = category === "client-po" || category === "supplier-po";
  const ready = file && !documentSelection(policy, category, file).error && (!needsPO || poNumber.trim());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const reference = needsPO ? poNumber.trim() : undefined;
    try {
      await attachDocument(transactionId, policy, category, file, reference);
    } catch (uploadError) {
      setError(getUploadError(uploadError));
      return;
    } finally {
      setBusy(false);
    }
    toast.success(`${file.name} uploaded`);
    onUploaded(category, reference);
  }

  return (
    <EntryDialog
      open
      busy={busy}
      onCancel={onClose}
      artwork="documents"
      title="Upload document"
      description={`Transaction #${transactionId}`}
    >
      <form onSubmit={submit} aria-busy={busy} className="entry-form">
        <fieldset disabled={busy} className="entry-fields">
          <EntryField id={`${id}-category`} label="Category" icon={Layers}>
            <select
              id={`${id}-category`}
              value={category}
              onChange={(event) => {
                setCategory(event.target.value as DocumentCategory);
                setPoNumber("");
                setError(null);
              }}
            >
              {Object.entries(documentCategories).map(([key, item]) => (
                <option key={key} value={key}>
                  {item.label}
                </option>
              ))}
            </select>
          </EntryField>
          {needsPO && (
            <EntryField id={`${id}-po`} label={documentCategories[category].label + " number"} icon={FileText}>
              <Input
                id={`${id}-po`}
                autoComplete="off"
                required
                maxLength={160}
                value={poNumber}
                placeholder="Enter the PO number"
                onChange={(event) => {
                  setPoNumber(event.target.value);
                  setError(null);
                }}
              />
            </EntryField>
          )}
          <DocumentPicker
            file={file}
            category={category}
            policy={policy}
            error={error}
            onChange={(next) => {
              setFile(next);
              setError(null);
            }}
          />
          <p className="text-sm text-muted-foreground">
            {needsPO
              ? `Uploading updates the ${documentCategories[category].label} number on this transaction.`
              : "Attach files at any stage. Only purchase orders need a PO number."}
          </p>
        </fieldset>
        <EntryActions
          busy={busy}
          disabled={!ready}
          onCancel={onClose}
          action="Upload document"
          pending="Uploading…"
          icon={Upload}
        />
      </form>
    </EntryDialog>
  );
}
