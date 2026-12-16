import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  File,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Mail,
  MoreHorizontal,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { trackTransactionWrite } from "../lib/transactionWrites";

import {
  deleteDocument,
  documentDownloadUrl,
  listDocuments,
  type DocumentCategory,
  type DocumentRecord,
} from "../lib/api";
import { formatEasternDate } from "../lib/dateTime";
import { documentCategories, formatBytes } from "../lib/documents";
import { DocumentUploadForm } from "./DocumentUploadForm";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Skeleton } from "./ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

interface DocumentsTabProps {
  transactionId: number;
  onDocumentsChanged?: (category?: DocumentCategory, poNumber?: string) => void;
}

function documentCategory(category: string) {
  return Object.hasOwn(documentCategories, category)
    ? documentCategories[category as DocumentCategory]
    : documentCategories.other;
}

function fileIcon(mime?: string | null) {
  if (mime === "message/rfc822") return <Mail aria-hidden className="size-4 text-muted-foreground" />;
  if (mime === "application/pdf") return <FileText aria-hidden className="size-4 text-primary" />;
  if (mime?.startsWith("image/")) return <ImageIcon aria-hidden className="size-4 text-[var(--color-info)]" />;
  return <File aria-hidden className="size-4 text-muted-foreground" />;
}

export function DocumentsTab({ transactionId, onDocumentsChanged }: DocumentsTabProps) {
  const requestId = useRef(0);
  const [register, setRegister] = useState<Awaited<ReturnType<typeof listDocuments>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setLoadError(null);

    try {
      const response = await listDocuments(transactionId);
      if (currentRequest !== requestId.current) return;
      setRegister(response);
    } catch (error: unknown) {
      if (currentRequest === requestId.current) {
        setLoadError(error instanceof Error ? error.message : "Please try again.");
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [transactionId]);

  useEffect(() => {
    void load();
    return () => {
      requestId.current += 1;
    };
  }, [load]);

  const visibleFiles = register?.items ?? [];

  const handleDelete = async (file: DocumentRecord) => {
    const confirmed = window.confirm(`Delete ${file.name}? This cannot be undone.`);
    if (!confirmed) return;

    setDeletingId(file.id);
    setActionError(null);

    try {
      await trackTransactionWrite(transactionId, () => deleteDocument(transactionId, file.id));
      onDocumentsChanged?.();
      await load();
      toast.success(`${file.name} was deleted`);
    } catch (error: unknown) {
      setActionError(error instanceof Error ? error.message : `${file.name} could not be deleted`);
    } finally {
      setDeletingId(null);
    }
  };

  const fileCountLabel = `${visibleFiles.length} ${visibleFiles.length === 1 ? "record" : "records"}`;

  return (
    <div className="space-y-7">
      <header className="border-b pb-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Transaction record</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">Documents</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Add correspondence, RFQs, purchase orders and invoices at any stage.</p>
      </header>

      {register?.upload_policy ? (
        <DocumentUploadForm
          transactionId={transactionId}
          policy={register.upload_policy}
          onUploaded={(category, reference) => {
            setActionError(null);
            onDocumentsChanged?.(category, reference);
            void load();
          }}
        />
      ) : loading ? (
        <Skeleton className="h-32" aria-label="Loading upload options" />
      ) : !loadError && (
        <div role="alert" className="space-y-3">
          <p className="text-sm text-destructive">Upload settings are unavailable.</p>
          <Button type="button" variant="outline" className="h-10" onClick={() => void load()}>
            <RefreshCw aria-hidden="true" />
            Try again
          </Button>
        </div>
      )}

      <section aria-labelledby="document-list-title" aria-busy={loading} className="overflow-hidden rounded-lg border bg-card shadow-[var(--shadow-card)]">
        <div className="flex flex-col gap-1 border-b bg-secondary px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 id="document-list-title" className="text-base font-semibold text-foreground">File register</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">Uploaded files remain private to authenticated IDC Energy users.</p>
          </div>
          <p className="text-sm font-medium text-muted-foreground" aria-live="polite">
            {loading ? "Loading files" : loadError ? "Files unavailable" : fileCountLabel}
          </p>
        </div>

        {actionError ? (
          <div role="alert" className="flex items-start gap-3 border-b bg-[var(--color-destructive-soft)] px-5 py-3 text-destructive">
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p className="text-sm font-medium">{actionError}</p>
          </div>
        ) : null}

        <Table className="table-fixed" aria-label="Uploaded transaction documents">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">File</TableHead>
              <TableHead scope="col" className="hidden w-32 md:table-cell">Category</TableHead>
              <TableHead scope="col" className="hidden w-40 lg:table-cell">Uploaded by</TableHead>
              <TableHead scope="col" className="hidden w-36 md:table-cell">Date</TableHead>
              <TableHead scope="col" className="w-14"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loadError ? (
              <TableRow className="hover:bg-card">
                <TableCell colSpan={5}>
                  <div role="alert" className="flex flex-col items-center whitespace-normal px-4 py-8 text-center">
                    <AlertCircle aria-hidden="true" className="size-5 text-destructive" />
                    <p className="mt-3 font-medium text-foreground">Documents could not be loaded</p>
                    <p className="mt-1 max-w-md whitespace-normal text-sm text-muted-foreground">{loadError}</p>
                    <Button type="button" variant="outline" className="mt-4 h-10" onClick={() => void load()}>
                      <RefreshCw aria-hidden="true" />
                      Try again
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : loading ? (
              Array.from({ length: 3 }, (_, index) => (
                <TableRow key={index} className="hover:bg-card">
                  <TableCell colSpan={5}><Skeleton className="h-8 w-full" /></TableCell>
                </TableRow>
              ))
            ) : visibleFiles.length === 0 ? (
              <TableRow className="hover:bg-card">
                <TableCell colSpan={5}>
                  <div className="flex flex-col items-center whitespace-normal px-4 py-10 text-center">
                    <span className="flex size-10 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                      <FileText aria-hidden="true" className="size-5" />
                    </span>
                    <p className="mt-3 font-medium text-foreground">No files uploaded yet</p>
                    <p className="mt-1 max-w-md whitespace-normal text-sm text-muted-foreground">Choose General for correspondence and other supporting files.</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              visibleFiles.map((file) => (
                <TableRow key={file.id}>
                  <TableCell className="whitespace-normal">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary">{fileIcon(file.mime_type)}</span>
                      <div className="min-w-0">
                        <p className="break-words font-medium text-foreground">{file.name}</p>
                        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                          <span className="md:hidden">{documentCategory(file.category).label}</span>
                          <span>{file.has_content ? formatBytes(file.size_bytes) : "No file attached"}</span>
                          <span className="break-words lg:hidden">{file.uploaded_by || "User unavailable"}</span>
                          <time className="md:hidden" dateTime={file.uploaded_at ?? undefined}>{formatEasternDate(file.uploaded_at)}</time>
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <Badge variant="outline" className={documentCategory(file.category).badge}>{documentCategory(file.category).label}</Badge>
                  </TableCell>
                  <TableCell className="hidden whitespace-normal break-words text-muted-foreground lg:table-cell">{file.uploaded_by || "User unavailable"}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell"><time dateTime={file.uploaded_at ?? undefined}>{formatEasternDate(file.uploaded_at)}</time></TableCell>
                  <TableCell className="px-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-10"
                          aria-label={`Actions for ${file.name}`}
                          disabled={deletingId === file.id}
                        >
                          {deletingId === file.id ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <MoreHorizontal aria-hidden="true" />}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {file.has_content && (
                          <DropdownMenuItem className="min-h-10" onClick={() => window.location.assign(documentDownloadUrl(transactionId, file.id))}>
                            <Download aria-hidden="true" />
                            Download
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem className="min-h-10 text-destructive focus:text-destructive" onClick={() => void handleDelete(file)}>
                          <Trash2 aria-hidden="true" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
