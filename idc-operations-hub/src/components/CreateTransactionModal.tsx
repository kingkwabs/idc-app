import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  LoaderCircle,
  PenLine,
  Plus,
  RefreshCw,
} from "lucide-react";

import {
  createClient,
  createTransaction,
  fetchClients,
  fetchDocumentUploadPolicy,
  type ClientOut,
  type DocumentUploadPolicy,
} from "../lib/api";
import { getUploadError } from "../lib/documents";
import { CreateClientModal } from "./CreateClientModal";
import { DocumentPicker } from "./DocumentPicker";
import { attachDocument, documentSelection } from "./documentUpload";
import { EntryActions, EntryDialog, EntryField } from "./EntryDialog";
import { Button } from "./ui/button";
import { Calendar } from "./ui/calendar";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

interface CreateTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: { createdId: number }) => void | Promise<void>;
}

function calendarDate(date: Date) {
  // A DayPicker value represents the chosen calendar day in the browser.
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function easternToday() {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" }).format(new Date());
  return new Date(date + "T12:00:00");
}

export function CreateTransactionModal({ isOpen, ...props }: CreateTransactionModalProps) {
  return isOpen ? <TransactionDraft {...props} /> : null;
}

function TransactionDraft({ onClose, onSubmit }: Omit<CreateTransactionModalProps, "isOpen">) {
  const [clients, setClients] = useState<ClientOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [clientError, setClientError] = useState("");
  const [request, retry] = useState(0);
  const [client, setClient] = useState<ClientOut | null>(null);
  const [adding, setAdding] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const [description, setDescription] = useState("");
  const [received, setReceived] = useState<Date>();
  const [policy, setPolicy] = useState<DocumentUploadPolicy | null>(null);
  const [policyError, setPolicyError] = useState(false);
  const [policyRequest, retryPolicy] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [createdId, setCreatedId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setClientError("");
    void fetchClients()
      .then((result) => {
        if (active) setClients(result.items);
      })
      .catch((error) => {
        if (active) setClientError(error instanceof Error ? error.message : "Could not load clients.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [request]);

  useEffect(() => {
    let active = true;
    setPolicyError(false);
    void fetchDocumentUploadPolicy()
      .then((result) => {
        if (active) setPolicy(result);
      })
      .catch(() => {
        if (active) setPolicyError(true);
      });
    return () => {
      active = false;
    };
  }, [policyRequest]);

  const fileError = file && policy && documentSelection(policy, "rfq", file).error;
  async function openRecord(id: number) {
    try {
      await onSubmit({ createdId: id });
      onClose();
    } catch {
      setFailure(`Transaction #${id} was created. Open it from Transactions if this page cannot load it.`);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || createdId !== null) return;
    setAttempted(true);
    if (!client || !received || !description.trim() || fileError || (file && !policy)) return;

    setFailure("");
    setBusy(true);
    try {
      const created = await createTransaction({
        client_id: client.id,
        date_received: calendarDate(received),
        item_description: description.trim(),
      });
      // The record already exists if the second request fails. Never offer Create again.
      setCreatedId(created.id);
      if (file && policy) {
        try {
          await attachDocument(created.id, policy, "rfq", file);
        } catch (error) {
          setFailure(
            `Transaction #${created.id} was created, but the upload of ${
              file.name
            } could not be confirmed. ${getUploadError(
              error
            )} Check Documents and upload the file there if it is missing.`
          );
          return;
        }
      }
      await openRecord(created.id);
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : "The transaction could not be created. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  function selectClient(value: ClientOut) {
    setClient(value);
    setChoosing(false);
    setFailure("");
  }

  if (adding)
    return (
      <CreateClientModal
        isOpen
        onClose={() => setAdding(false)}
        onSubmit={async (data) => {
          const created = await createClient(data);
          setClients((list) => [...list, created].sort((a, b) => a.name.localeCompare(b.name)));
          setClientError("");
          selectClient(created);
        }}
      />
    );

  const invalidClient = attempted && !client;
  const invalidDescription = attempted && !description.trim();
  const invalidDate = attempted && !received;

  return (
    <EntryDialog
      open
      busy={busy}
      onCancel={onClose}
      artwork="documents"
      title={createdId ? "Transaction created" : "New transaction"}
      description={createdId ? "The RFQ record has been saved." : "Start with the client’s RFQ."}
    >
      {createdId !== null ? (
        <div className="entry-form">
          <div className="entry-fields">
            {busy ? (
              <p role="status" className="flex items-center gap-2">
                <LoaderCircle className="size-4 animate-spin" aria-hidden />
                {file ? "Attaching RFQ…" : "Opening transaction…"}
              </p>
            ) : (
              <p className="entry-error break-words" role="alert">
                {failure}
              </p>
            )}
          </div>
          <div className="entry-actions">
            <Button disabled={busy} onClick={() => void openRecord(createdId)}>
              Open transaction <ArrowRight aria-hidden />
            </Button>
          </div>
        </div>
      ) : (
        <form className="entry-form" onSubmit={submit} noValidate>
          <fieldset className="entry-fields" disabled={busy}>
            {failure && (
              <div className="entry-error" role="alert">
                <strong>Transaction not created</strong>
                <p>{failure}</p>
              </div>
            )}
            <div>
              <EntryField
                id="transaction-client"
                label="Client"
                icon={Building2}
                required
                error={invalidClient ? "Select the client for this transaction." : undefined}
                action={
                  <button
                    type="button"
                    className="entry-add"
                    disabled={busy || loading}
                    onClick={() => setAdding(true)}
                  >
                    <Plus aria-hidden size={15} />
                    Add client
                  </button>
                }
              >
                <Popover open={choosing} onOpenChange={setChoosing}>
                  <PopoverTrigger asChild>
                    <button
                      id="transaction-client"
                      type="button"
                      className="entry-trigger"
                      aria-invalid={invalidClient}
                      aria-describedby={invalidClient ? "transaction-client-error" : "transaction-client-state"}
                      disabled={busy || loading || !!clientError || !clients.length}
                    >
                      <span className={client ? "truncate" : "text-muted-foreground"}>
                        {client?.name || (loading ? "Loading clients…" : "Select a client")}
                      </span>
                      <ChevronDown aria-hidden className="size-4 shrink-0" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] rounded-2xl p-1">
                    <Command label="Clients">
                      <CommandInput placeholder="Search clients" />
                      <CommandList>
                        <CommandEmpty>No matching clients</CommandEmpty>
                        {clients.map((item) => (
                          <CommandItem
                            key={item.id}
                            value={String(item.id)}
                            keywords={[item.name]}
                            onSelect={() => selectClient(item)}
                          >
                            <span className="min-w-0 break-words">{item.name}</span>
                            {item.id === client?.id && <Check aria-hidden className="ml-auto" />}
                          </CommandItem>
                        ))}
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </EntryField>
              <div id="transaction-client-state" aria-live="polite" className="text-sm">
                {clientError ? (
                  <p className="entry-error">
                    {clientError}{" "}
                    <Button type="button" variant="outline" size="sm" onClick={() => retry((n) => n + 1)}>
                      <RefreshCw aria-hidden />
                      Retry
                    </Button>
                  </p>
                ) : (
                  !loading && !clients.length && <p>Use Add client to create your first client.</p>
                )}
              </div>
            </div>
            <EntryField
              id="transaction-description"
              label="Description"
              icon={PenLine}
              required
              error={invalidDescription ? "Enter a concise transaction description." : undefined}
            >
              <Input
                type="text"
                id="transaction-description"
                autoComplete="off"
                required
                value={description}
                aria-invalid={invalidDescription}
                aria-describedby={invalidDescription ? "transaction-description-error" : undefined}
                placeholder="e.g. Turbine seal kit"
                onChange={(e) => {
                  setDescription(e.target.value);
                  setFailure("");
                }}
              />
            </EntryField>
            <EntryField
              id="transaction-date"
              label="RFQ received date"
              icon={CalendarDays}
              required
              error={invalidDate ? "Select the date the RFQ was received." : undefined}
            >
              <Popover open={calendar} onOpenChange={setCalendar}>
                <PopoverTrigger asChild>
                  <button
                    className="entry-trigger"
                    type="button"
                    id="transaction-date"
                    aria-invalid={invalidDate}
                    aria-describedby={invalidDate ? "transaction-date-error" : undefined}
                  >
                    {received ? (
                      received.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
                    ) : (
                      <span className="text-muted-foreground">Select a date</span>
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-auto p-0">
                  <Calendar
                    mode="single"
                    selected={received}
                    today={easternToday()}
                    defaultMonth={received || easternToday()}
                    initialFocus
                    onSelect={(date) => {
                      setReceived(date);
                      setCalendar(false);
                      setFailure("");
                    }}
                  />
                </PopoverContent>
              </Popover>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="entry-today"
                onClick={() => {
                  setReceived(easternToday());
                  setFailure("");
                }}
              >
                Today
              </Button>
            </EntryField>
            {policy ? (
              <DocumentPicker optional category="rfq" policy={policy} file={file} onChange={setFile} />
            ) : policyError ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm" role="alert">
                <span>Attachment settings unavailable. You can upload the RFQ later.</span>
                <Button type="button" variant="outline" size="sm" onClick={() => retryPolicy((n) => n + 1)}>
                  Retry upload settings
                </Button>
              </div>
            ) : (
              <p className="text-sm" role="status">
                Loading attachment settings…
              </p>
            )}
          </fieldset>
          <EntryActions
            action="Create transaction"
            pending="Creating…"
            onCancel={onClose}
            busy={busy}
            disabled={loading || !!clientError || !clients.length || !!fileError}
          />
        </form>
      )}
    </EntryDialog>
  );
}
