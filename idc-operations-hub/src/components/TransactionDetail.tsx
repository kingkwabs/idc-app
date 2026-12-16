import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ProgressTracker } from "./ProgressTracker";
import { TabNavigation } from "./TabNavigation";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Skeleton } from "./ui/skeleton";
import { FinancialsTab } from "./FinancialsTab";
import { ShipmentTab } from "./ShipmentTab";
import { DocumentsTab } from "./DocumentsTab";
import { ActivityLog } from "./ActivityLog";
import { TransactionReportActions } from "../reports/TransactionReportActions";
import {
  deleteTransaction,
  fetchClients,
  fetchTransaction,
  updateRefs,
  updateTransaction,
  upsertShipment,
} from "../lib/api";
import type { ShipmentDetails, TransactionOut } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatCalendarDate } from "../lib/dateTime";
import { getWorkflowStatusLabel, WORKFLOW_STEPS } from "../lib/workflowStatus";

interface TransactionDetailProps {
  onBack: () => void;
  backLabel: string;
}

type WorkspaceTab = "documents" | "shipment" | "financials";
type ReferenceField = "rfq_number" | "client_po_number" | "supplier_po_number";

const WORKSPACE_TABS = [
  { id: "documents", label: "Documents" },
  { id: "shipment", label: "Shipment" },
  { id: "financials", label: "Financials" },
];

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function formatReceivedDate(value?: string | null) {
  return formatCalendarDate(value, "Not recorded");
}

export function TransactionDetail({ onBack, backLabel }: TransactionDetailProps) {
  const { id } = useParams();
  const { user } = useAuth();
  const transactionId = Number(id);
  const hasValidTransactionId = Number.isInteger(transactionId) && transactionId > 0;
  const [transaction, setTransaction] = useState<TransactionOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activityRevision, setActivityRevision] = useState(0);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("documents");
  const [clientName, setClientName] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [loadRequestKey, setLoadRequestKey] = useState(0);
  const [referenceEditor, setReferenceEditor] = useState<{
    field: ReferenceField;
    label: string;
  } | null>(null);
  const [referenceValue, setReferenceValue] = useState("");

  useEffect(() => {
    if (!hasValidTransactionId) {
      setTransaction(null);
      setLoadError("This transaction link is invalid.");
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    setTransaction(null);
    setClientName(null);

    void Promise.allSettled([
      fetchTransaction(transactionId),
      fetchClients(),
    ]).then(([transactionResult, clientResult]) => {
      if (cancelled) return;

      if (transactionResult.status === "rejected") {
        setLoadError(getErrorMessage(transactionResult.reason, "Failed to load this transaction."));
        setLoading(false);
        return;
      }

      setTransaction(transactionResult.value);
      if (clientResult.status === "fulfilled") {
        const client = clientResult.value.items.find(
          (item) => item.id === transactionResult.value.client_id,
        );
        setClientName(client?.name ?? null);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [hasValidTransactionId, loadRequestKey, transactionId]);

  const reload = useCallback(async () => {
    if (!hasValidTransactionId) throw new Error("Invalid transaction ID.");
    const data = await fetchTransaction(transactionId);
    setTransaction((current) => current?.id === transactionId ? data : current);
    setActivityRevision((revision) => revision + 1);
  }, [hasValidTransactionId, transactionId]);

  const handleTrackerAdvance = async (nextIndex: number) => {
    if (!hasValidTransactionId) throw new Error("Invalid transaction ID.");
    const nextStatus = WORKFLOW_STEPS[nextIndex];
    if (!nextStatus) throw new Error("Invalid workflow stage.");

    if (pendingAction) throw new Error("Wait for the current change to finish.");
    setPendingAction("workflow");
    try {
      const updated = await updateTransaction(transactionId, {
        status: nextStatus.id,
        status_reason: `Advanced through the workflow tracker to ${nextStatus.label}.`,
      });
      setTransaction((current) => current?.id === transactionId ? updated : current);
      setActivityRevision((revision) => revision + 1);
    } finally {
      setPendingAction(null);
    }
  };

  const saveShipment = async (changes: Partial<ShipmentDetails>) => {
    if (pendingAction) throw new Error("Wait for the current change to finish.");
    setPendingAction("shipment");
    setActionError(null);
    try {
      const { status, shipment } = await upsertShipment(transactionId, changes);
      setTransaction((current) => current?.id === transactionId ? { ...current, status } : current);
      setActivityRevision((revision) => revision + 1);
      return shipment;
    } finally {
      setPendingAction(null);
    }
  };

  const handleInvoiceCreated = async () => {
    try {
      await reload();
    } catch (error) {
      const message = getErrorMessage(
        error,
        "The invoice was created, but its status could not be refreshed.",
      );
      setActionError(message);
      toast.warning("Invoice created; transaction refresh needed", {
        description: message,
      });
    }
  };

  const openReferenceEditor = (
    field: ReferenceField,
    label: string,
    currentValue?: string | null,
  ) => {
    if (!hasValidTransactionId || pendingAction) return;
    setReferenceEditor({ field, label });
    setReferenceValue(currentValue ?? "");
  };

  const handleReferenceSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!referenceEditor || !hasValidTransactionId || pendingAction) return;

    const { field, label } = referenceEditor;
    const normalizedValue = referenceValue.trim();
    const actionKey = `reference-${field}`;
    setPendingAction(actionKey);
    setActionError(null);

    try {
      const payload: Partial<Record<ReferenceField, string>> = {
        [field]: normalizedValue,
      };
      await updateRefs(transactionId, payload);
      setTransaction((current) => current?.id === transactionId ? { ...current, [field]: normalizedValue || null } : current);
      setActivityRevision((revision) => revision + 1);
      setReferenceEditor(null);
      toast.success(`${label} updated`);
    } catch (error) {
      const message = getErrorMessage(error, `${label} could not be updated.`);
      setActionError(message);
      toast.error(`${label} not updated`, { description: message });
    } finally {
      setPendingAction(null);
    }
  };

  const handleDelete = async () => {
    if (!hasValidTransactionId || pendingAction) return;
    const confirmed = window.confirm(
      "This permanently deletes the transaction and its documents, shipment details, and activity history. This action cannot be undone. Continue?",
    );
    if (!confirmed) return;

    setPendingAction("delete");
    setActionError(null);
    try {
      await deleteTransaction(transactionId);
      onBack();
    } catch (error) {
      const message = getErrorMessage(error, "The transaction could not be deleted.");
      setActionError(message);
      toast.error("Transaction not deleted", { description: message });
      setPendingAction(null);
    }
  };

  if (loading || (transaction && transaction.id !== transactionId)) {
    return (
      <div aria-busy="true" aria-label="Loading transaction" className="space-y-6">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {backLabel}
        </Button>
        <span className="sr-only">Loading transaction details...</span>
        <div className="space-y-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-9 w-full max-w-lg" />
        </div>
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-56 w-full" />
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-80 lg:col-span-2" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }

  if (loadError || !transaction) {
    return (
      <div className="space-y-6">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {backLabel}
        </Button>
        <section
          role="alert"
          className="rounded-lg border border-destructive bg-card p-6 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div>
              <h1 className="text-lg font-semibold text-foreground">Transaction unavailable</h1>
              <p className="mt-1 max-w-2xl text-sm leading-5 text-muted-foreground">
                {loadError ?? "This transaction could not be found."}
              </p>
            </div>
          </div>
          {hasValidTransactionId ? (
            <Button
              type="button"
              variant="outline"
              className="mt-5"
              onClick={() => setLoadRequestKey((key) => key + 1)}
            >
              <RefreshCw aria-hidden="true" />
              Try again
            </Button>
          ) : null}
        </section>
      </div>
    );
  }

  const isInvoiceCreated = Boolean(
    transaction.quickbooks_invoice_id || transaction.quickbooks_invoice_status === "succeeded",
  );
  // Older API responses do not account for all saved invoice attempts.
  const canDelete = user?.role === "admin" && transaction.deletion_protected === false && !(
    transaction.quickbooks_invoice_id ||
    transaction.quickbooks_invoice_number ||
    transaction.invoiced_at ||
    ["pending", "succeeded", "unknown"].includes(transaction.quickbooks_invoice_status || "")
  );
  const referenceRows: Array<{ field: ReferenceField; label: string; value?: string | null }> = [
    { field: "rfq_number", label: "RFQ number", value: transaction.rfq_number },
    { field: "client_po_number", label: "Client PO number", value: transaction.client_po_number },
    { field: "supplier_po_number", label: "Supplier PO number", value: transaction.supplier_po_number },
  ];

  const renderActiveTab = () => {
    if (activeTab === "financials") {
      return (
        <div className="space-y-5">
          {isInvoiceCreated ? (
            <div className="rounded-md border border-[var(--color-success)] bg-[var(--color-success-soft)] p-4 text-[var(--color-success)]">
              <div className="flex items-start gap-3">
                <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                <div>
                  <p className="font-semibold">QuickBooks invoice created</p>
                  <p className="mt-1 text-sm leading-5">
                    {transaction.quickbooks_invoice_number
                      ? `Invoice ${transaction.quickbooks_invoice_number} is recorded in QuickBooks. `
                      : "The invoice is recorded in QuickBooks. "}
                    Invoicing does not mean payment was received. Advance to Payment Received only after the client payment lands.
                  </p>
                </div>
              </div>
            </div>
          ) : null}
          <FinancialsTab
            onInvoiceCreated={handleInvoiceCreated}
            transactionId={transactionId}
            canManageQuickBooks={user?.role === "admin"}
            clientPoAmount={transaction.client_po_amount ?? null}
            clientQuoteCurrency={transaction.client_quote_currency}
            clientQuoteAmount={transaction.client_quote_amount ?? null}
            supplierPoAmount={transaction.supplier_po_amount ?? null}
            onAmountsSaved={reload}
          />
        </div>
      );
    }

    if (activeTab === "shipment") {
      return (
        <ShipmentTab
          transactionId={transactionId}
          status={transaction.status}
          locked={transaction.shipment_locked}
          disabled={pendingAction !== null}
          onSave={saveShipment}
        />
      );
    }

    return (
      <DocumentsTab
        key={transactionId}
        transactionId={transactionId}
        onDocumentsChanged={(category, poNumber) => {
          setActivityRevision((revision) => revision + 1);
          if (!poNumber || (category !== "client-po" && category !== "supplier-po")) return;
          const field = category === "client-po" ? "client_po_number" : "supplier_po_number";
          setTransaction((current) => current?.id === transactionId ? { ...current, [field]: poNumber } : current);
        }}
      />
    );
  };

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {backLabel}
        </Button>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Transaction <span data-numeric="true">#{transaction.id}</span>
            </p>
            <h1 className="mt-1 break-words text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
              {transaction.item_description || "Untitled transaction"}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {clientName ?? `Client #${transaction.client_id}`}
            </p>
          </div>

          {canDelete ? (
            <Button
              type="button"
              variant="destructive"
              disabled={pendingAction !== null}
              onClick={() => void handleDelete()}
              className="w-full sm:w-auto"
            >
              {pendingAction === "delete" ? (
                <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Trash2 aria-hidden="true" />
              )}
              {pendingAction === "delete" ? "Deleting..." : "Delete transaction"}
            </Button>
          ) : null}
        </div>
      </header>

      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-md border border-destructive bg-[var(--color-destructive-soft)] p-4 text-destructive"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="text-sm font-semibold">Action not completed</p>
            <p className="mt-1 text-sm leading-5">{actionError}</p>
          </div>
        </div>
      ) : null}

      <section aria-labelledby="transaction-summary-title" className="rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="transaction-summary-title" className="text-base font-semibold text-foreground">
              Transaction summary
            </h2>
            <span className="inline-flex w-fit items-center rounded-full border border-[var(--color-accent-border)] bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
              {getWorkflowStatusLabel(transaction.status)}
            </span>
          </div>
          <TransactionReportActions key={transaction.id} transactionId={transaction.id} disabled={pendingAction !== null} />
        </div>

        <dl className="mt-5 grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <dt className="text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">Client</dt>
            <dd className="mt-1 text-sm font-medium text-foreground">
              {clientName ?? `Client #${transaction.client_id}`}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">RFQ received</dt>
            <dd data-numeric="true" className="mt-1 text-sm font-medium text-foreground">
              {formatReceivedDate(transaction.date_received)}
            </dd>
          </div>

          {referenceRows.map(({ field, label, value }) => {
            const actionKey = `reference-${field}`;
            return (
              <div key={field}>
                <dt className="text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">
                  {label}
                </dt>
                <dd className="mt-1 flex min-h-8 items-center gap-2 text-sm font-medium text-foreground">
                  <span className="min-w-0 truncate" title={value || undefined}>{value || "Not recorded"}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pendingAction !== null}
                    aria-label={`Edit ${label}`}
                    onClick={() => openReferenceEditor(field, label, value)}
                  >
                    {pendingAction === actionKey ? (
                      <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                    ) : (
                      <Pencil aria-hidden="true" />
                    )}
                    Edit
                  </Button>
                </dd>
              </div>
            );
          })}

          <div className="sm:col-span-2 xl:col-span-3">
            <dt className="text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">Description</dt>
            <dd className="mt-1 break-words text-sm leading-5 text-foreground">
              {transaction.item_description || "No description recorded."}
            </dd>
          </div>
        </dl>
      </section>

      <ProgressTracker
        status={transaction.status}
        disabled={pendingAction !== null}
        onStepAdvance={handleTrackerAdvance}
      />

      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-3">
        <section aria-labelledby="transaction-workspace-title" className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)] 2xl:col-span-2">
          <div className="border-b border-border px-4 py-4 sm:px-5">
            <h2 id="transaction-workspace-title" className="text-base font-semibold text-foreground">
              Transaction workspace
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage the documents, fulfillment details, and financial record for this transaction.
            </p>
          </div>
          <div className="px-4 pt-2 sm:px-5">
            <TabNavigation
              tabs={WORKSPACE_TABS}
              activeTab={activeTab}
              onTabChange={(tabId) => setActiveTab(tabId as WorkspaceTab)}
              completedTabs={{ financials: isInvoiceCreated }}
              ariaLabel="Transaction workspace sections"
            />
          </div>
          <div
            role="tabpanel"
            tabIndex={0}
            aria-label={`${WORKSPACE_TABS.find((tab) => tab.id === activeTab)?.label} workspace`}
            className="min-h-72 p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-ring-soft)] sm:p-5"
          >
            {renderActiveTab()}
          </div>
        </section>

        <aside aria-label="Transaction activity">
          <ActivityLog key={activityRevision} transactionId={transactionId} />
        </aside>
      </div>

      <Dialog
        open={referenceEditor !== null}
        onOpenChange={(open) => {
          if (!open && pendingAction === null) setReferenceEditor(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {referenceEditor?.label || "reference"}</DialogTitle>
            <DialogDescription>Update the operational reference stored on this transaction.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReferenceSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="transaction-reference-value">{referenceEditor?.label}</Label>
              <Input
                id="transaction-reference-value"
                autoFocus
                maxLength={160}
                value={referenceValue}
                onChange={(event) => setReferenceValue(event.target.value)}
                disabled={pendingAction !== null}
                placeholder="Leave blank to clear"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReferenceEditor(null)} disabled={pendingAction !== null}>Cancel</Button>
              <Button type="submit" disabled={pendingAction !== null}>
                {pendingAction?.startsWith("reference-") ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : null}
                {pendingAction?.startsWith("reference-") ? "Saving..." : "Save reference"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
