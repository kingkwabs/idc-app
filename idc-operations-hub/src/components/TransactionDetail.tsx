import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocation, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CircleDollarSign,
  ClipboardList,
  FileText,
  FolderOpen,
  History,
  LayoutGrid,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  Truck,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { confirmTransactionStage } from "./confirmTransactionStage";
import { HubHero, HubSurface } from "./HubLayout";
import { ManualStatusChangeModal } from "./ManualStatusChangeModal";
import { TransactionCompanies } from "./TransactionCompanies";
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
import { formatMoney } from "../lib/money";
import { getCanonicalWorkflowStatus, getWorkflowStatusLabel, WORKFLOW_STEPS } from "../lib/workflowStatus";
import "../styles/transaction-detail.css";

interface TransactionDetailProps {
  onBack: () => void;
  backLabel: string;
}

type ReferenceField = "rfq_number" | "client_po_number" | "supplier_po_number";

const WORKSPACE_TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "documents", label: "Documents", icon: FolderOpen },
  { id: "shipment", label: "Shipment", icon: Truck },
  { id: "financials", label: "Financials", icon: CircleDollarSign },
  { id: "activity", label: "Activity", icon: History },
] as const;
type WorkspaceTab = typeof WORKSPACE_TABS[number]["id"];

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function formatReceivedDate(value?: string | null) {
  return formatCalendarDate(value, "Not recorded");
}

export function TransactionDetail(props: TransactionDetailProps) {
  const { id } = useParams();
  return <TransactionRecord key={id} transactionId={Number(id)} {...props} />;
}

function TransactionRecord({ onBack, backLabel, transactionId }: TransactionDetailProps & { transactionId: number }) {
  const { user } = useAuth();
  const location = useLocation();
  const hasValidTransactionId = Number.isInteger(transactionId) && transactionId > 0;
  const [transaction, setTransaction] = useState<TransactionOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    () => WORKSPACE_TABS.find((tab) => tab.id === location.state?.transactionTab)?.id ?? "overview",
  );
  const [openUpload, setOpenUpload] = useState(false);
  const [overriding, setOverriding] = useState(false);
  const [clientName, setClientName] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [loadRequestKey, setLoadRequestKey] = useState(0);
  const [activityRevision, setActivityRevision] = useState(0);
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
    setTransaction(data);
  }, [hasValidTransactionId, transactionId]);

  const handleTrackerAdvance = async (nextIndex: number) => {
    if (!hasValidTransactionId) throw new Error("Invalid transaction ID.");
    const nextStatus = WORKFLOW_STEPS[nextIndex];
    if (!nextStatus) throw new Error("Invalid workflow stage.");
    await saveStatus(nextStatus.id, `Advanced through the workflow tracker to ${nextStatus.label}.`);
  };

  const saveStatus = async (status: string, reason: string) => {
    if (pendingAction) throw new Error("Wait for the current change to finish.");
    setPendingAction("workflow");
    try {
      const updated = await updateTransaction(transactionId, {
        status,
        status_reason: reason,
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
      setTransaction((current) => current ? { ...current, [field]: normalizedValue || null } : current);
      setReferenceEditor(null);
      setActivityRevision((revision) => revision + 1);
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
      <div aria-busy="true" aria-label="Loading transaction" className="hub-panel space-y-6">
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
      <div className="hub-panel space-y-6">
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
  const hasProtectedQuickBooksHistory = Boolean(
    transaction.quickbooks_invoice_id ||
    transaction.invoiced_at ||
    ["pending", "succeeded", "unknown"].includes(transaction.quickbooks_invoice_status || ""),
  );
  const referenceRows: Array<{ field: ReferenceField; label: string; value?: string | null }> = [
    { field: "rfq_number", label: "RFQ number", value: transaction.rfq_number },
    { field: "client_po_number", label: "Client PO number", value: transaction.client_po_number },
    { field: "supplier_po_number", label: "Supplier PO number", value: transaction.supplier_po_number },
  ];

  const renderWorkspace = () => {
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
            clientQuoteAmount={transaction.client_quote_amount ?? null}
            supplierPoAmount={transaction.supplier_po_amount ?? null}
            onAmountsSaved={reload}
          />
        </div>
      );
    }

    return (
      <DocumentsTab
        openUpload={openUpload}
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

  const overview = activeTab === "overview";
  const amount = transaction.client_po_amount ?? transaction.client_quote_amount;
  const changeTab = (tab: WorkspaceTab, upload = false) => {
    setOpenUpload(upload);
    setActiveTab(tab);
  };

  return (
    <>
      <HubHero
        title={transaction.item_description || "Untitled transaction"}
        artwork="rotor"
        className="tx-hero"
        eyebrow={(
          <>
            <button type="button" className="inline-flex items-center gap-2 hover:underline" onClick={onBack}>
              <ArrowLeft aria-hidden size={16} />{backLabel}
            </button>
            <span aria-hidden>/</span>
            <span><span className="sr-only">Transaction </span>#{transaction.id}</span>
          </>
        )}
        actions={(
          <>
            {overview && (
              <Button type="button" variant="outline" onClick={() => changeTab("documents", true)}>
                <Upload aria-hidden /> Upload document
              </Button>
            )}
            <Button type="button" disabled={pendingAction !== null} onClick={() => setOverriding(true)}>
              <Pencil aria-hidden /> Update status
            </Button>
          </>
        )}
      />
      <TabNavigation
        panelId="transaction-space"
        tabs={WORKSPACE_TABS}
        activeTab={activeTab}
        onTabChange={changeTab}
        completedTabs={{ financials: isInvoiceCreated }}
        ariaLabel="Transaction workspace sections"
      />
      <HubSurface>
        {actionError && (
          <div role="alert" className="mb-3 flex items-start gap-3 rounded-md border border-destructive bg-[var(--color-destructive-soft)] p-4 text-destructive">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="text-sm font-semibold">Action not completed</p>
              <p className="mt-1 text-sm leading-5">{actionError}</p>
            </div>
          </div>
        )}
        <div
          id="transaction-space"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby={`transaction-space-${activeTab}`}
          className="hub-grid tx-layout"
          data-view={activeTab}
        >
          {overview && (
            <ProgressTracker status={transaction.status} disabled={pendingAction !== null} onStepAdvance={handleTrackerAdvance} />
          )}
          {(activeTab === "documents" || activeTab === "financials") && (
            <div className="hub-panel tx-workspace">{renderWorkspace()}</div>
          )}
          {(overview || activeTab === "shipment") && (
            <div className="hub-panel tx-carrier">
              <ShipmentTab
                transactionId={transactionId}
                status={transaction.status}
                disabled={pendingAction !== null}
                onSave={saveShipment}
                onOpen={overview ? () => changeTab("shipment") : undefined}
              />
            </div>
          )}
          {(overview || activeTab === "activity") && (
            <ActivityLog
              key={activityRevision}
              transactionId={transactionId}
              onViewAll={overview ? () => changeTab("activity") : undefined}
            />
          )}
          <aside className="hub-grid tx-context" aria-label="Transaction summary">
            {activeTab !== "financials" && (
              <TransactionCompanies
                transactionId={transactionId}
                clientId={transaction.client_id}
                clientName={clientName}
                onLinkSupplier={() => changeTab("financials")}
              />
            )}
            <section className="hub-panel tx-order" aria-labelledby="transaction-summary-title">
              <h2 id="transaction-summary-title" className="tx-heading"><ClipboardList aria-hidden />Order details</h2>
              <dl className="mt-3 divide-y">
                {!overview && <div><dt>Status</dt><dd>{getWorkflowStatusLabel(transaction.status)}</dd></div>}
                {activeTab === "financials" && <div><dt>Client</dt><dd>{clientName ?? `Client #${transaction.client_id}`}</dd></div>}
                <div>
                  <dt>{transaction.client_po_amount == null && amount != null ? "Client proposal" : "Client PO value"}</dt>
                  <dd className={amount != null ? "tx-amount" : undefined}>
                    {amount != null ? formatMoney(amount, transaction.client_quote_currency) : "Not recorded"}
                  </dd>
                </div>
                <div><dt>RFQ received</dt><dd>{formatReceivedDate(transaction.date_received)}</dd></div>
                {referenceRows.map(({ field, label, value }) => (
                  <div key={field}>
                    <dt>{label}</dt>
                    <dd>
                      <span>{value || "Not recorded"}</span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={pendingAction !== null}
                        aria-label={`Edit ${label}`}
                        title={`Edit ${label}`}
                        onClick={() => openReferenceEditor(field, label, value)}
                      >
                        {pendingAction === `reference-${field}` ? (
                          <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" />
                        ) : <Pencil aria-hidden />}
                      </Button>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="hub-panel tx-report space-y-4" aria-labelledby="transaction-report-title">
              <h2 id="transaction-report-title" className="tx-heading"><FileText aria-hidden />Management report</h2>
              <TransactionReportActions transactionId={transactionId} disabled={pendingAction !== null} />
              {user?.role === "admin" && !hasProtectedQuickBooksHistory && (
                <div className="border-t pt-4">
                  <Button type="button" variant="outline" className="text-destructive"
                    disabled={pendingAction !== null} onClick={() => void handleDelete()}>
                    {pendingAction === "delete" ? (
                      <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" />
                    ) : <Trash2 aria-hidden />}
                    {pendingAction === "delete" ? "Deleting..." : "Delete transaction"}
                  </Button>
                </div>
              )}
            </section>
          </aside>
        </div>
      </HubSurface>
      <ManualStatusChangeModal
        isOpen={overriding}
        onClose={() => setOverriding(false)}
        currentStatus={getCanonicalWorkflowStatus(transaction.status)}
        onSubmit={async ({ newStatus, reason }) => {
          if (!confirmTransactionStage(newStatus)) return;
          await saveStatus(newStatus, reason);
          setOverriding(false);
          toast.success("Transaction status updated");
        }}
      />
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
    </>
  );
}
