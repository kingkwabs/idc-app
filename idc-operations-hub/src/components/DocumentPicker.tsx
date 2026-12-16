import { useId, useRef } from "react";
import { CloudUpload, FileText, X } from "lucide-react";
import type { DocumentCategory, DocumentUploadPolicy } from "../lib/api";
import { formatBytes } from "../lib/documents";
import { documentSelection } from "./documentUpload";
import { Label } from "./ui/label";
import { Button } from "./ui/button";

type DocumentPickerProps = {
  policy: DocumentUploadPolicy;
  category: DocumentCategory;
  file: File | null;
  optional?: boolean;
  onChange: (file: File | null) => void;
  error?: string | null;
};

export function DocumentPicker({ policy, category, file, optional, onChange, error }: DocumentPickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const { error: fileError, suffixes, sizeLimit } = documentSelection(policy, category, file);
  const problem = fileError || error;
  const hint = suffixes
    .map((suffix) => (suffix === ".eml" ? "saved email (.eml)" : suffix.slice(1).toUpperCase()))
    .join(", ");
  return (
    <div className="entry-field entry-wide">
      <div className="entry-caption">
        <Label htmlFor={id}>{optional ? "RFQ document" : "File"}</Label>
        {optional && <span className="text-xs text-muted-foreground">Optional</span>}
      </div>
      <div className="entry-drop">
        <input
          id={id}
          ref={input}
          type="file"
          required={!optional}
          accept={suffixes.join(",")}
          aria-invalid={!!problem}
          aria-describedby={id + "-help" + (problem ? " " + id + "-error" : "")}
          onChange={(e) => onChange(e.currentTarget.files?.[0] ?? null)}
        />
        <span className="entry-drop-icon">
          {file ? <FileText aria-hidden size={21} /> : <CloudUpload aria-hidden size={23} />}
        </span>
        <div className="min-w-0">
          <p className="break-words font-medium">
            {file?.name || (
              <>
                <span className="hidden sm:inline">Drop a file here or </span>
                <span className="text-primary underline underline-offset-2">Browse files</span>
              </>
            )}
          </p>
          <p id={id + "-help"} className="mt-1 text-[13px] text-muted-foreground">
            {file ? formatBytes(file.size) : hint + " · Up to " + sizeLimit}
          </p>
        </div>
        {file && (
          <Button
            type="button"
            className="relative"
            variant="outline"
            size="icon"
            aria-label="Remove file"
            onClick={() => {
              if (input.current) input.current.value = "";
              onChange(null);
            }}
          >
            <X aria-hidden />
          </Button>
        )}
      </div>
      {problem && (
        <p role="alert" className="entry-error" id={id + "-error"}>
          {problem}
        </p>
      )}
    </div>
  );
}
