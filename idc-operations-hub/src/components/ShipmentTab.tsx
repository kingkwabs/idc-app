import { useEffect, useState, type FormEvent } from "react";
import { Info, LoaderCircle, Pencil, Truck } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getShipment, type ShipmentDetails } from "../lib/api";
import { shipmentFields } from "../lib/shipment";
import { shipmentConfirmationAdvances } from "../lib/workflowStatus";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

interface ShipmentTabProps {
  transactionId: number;
  status?: string | null;
  disabled?: boolean;
  onSave: (changes: Partial<ShipmentDetails>) => Promise<ShipmentDetails>;
}

export function ShipmentTab(props: ShipmentTabProps) {
  return <ShipmentRecord key={props.transactionId} {...props} />;
}

function ShipmentRecord({ transactionId, status, disabled, onSave }: ShipmentTabProps) {
  const [saved, setSaved] = useState<Partial<ShipmentDetails> | null>(null);
  const [editing, setEditing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void getShipment(transactionId, signal).then(
      (record) => { if (!signal.aborted) setSaved(record); },
      () => { if (!signal.aborted) setLoadFailed(true); },
    );
    return () => controller.abort();
  }, [transactionId, attempt]);

  if (loadFailed) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-destructive">Could not load shipment details.</p>
        <Button variant="outline" onClick={() => { setLoadFailed(false); setAttempt((value) => value + 1); }}>
          Try again
        </Button>
      </div>
    );
  }
  if (!saved) return <p role="status" className="text-sm text-muted-foreground">Loading shipment details…</p>;

  // The API also blocks legacy hold and cancellation descriptions.
  const locked = /hold|cancel/i.test(status ?? "");
  // A manually advanced workflow can reach delivery without a shipment record.
  const exists = Object.keys(saved).length > 0;
  if (!locked && (!exists || editing)) {
    return (
      <ShipmentForm
        saved={saved}
        disabled={disabled}
        advances={!exists && shipmentConfirmationAdvances(status)}
        onCancel={exists ? () => setEditing(false) : undefined}
        onSave={async (changes) => {
          const record = await onSave(changes);
          setSaved(record);
          setEditing(false);
          toast.success(exists ? "Shipment updated" : "Shipment saved");
        }}
      />
    );
  }

  return (
    <section aria-labelledby="shipment-title" className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Logistics</p>
          <h2 id="shipment-title" className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Shipment details
          </h2>
        </div>
        {!locked && (
          <Button type="button" variant="outline" disabled={disabled} onClick={() => setEditing(true)}>
            <Pencil aria-hidden /> Edit shipment
          </Button>
        )}
      </header>
      {exists ? (
        <dl className="grid gap-5 rounded-lg border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6 md:grid-cols-2">
          {shipmentFields(saved).map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">{label}</dt>
              <dd data-numeric="true" className="mt-1 break-words text-sm font-medium text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm">No shipment details recorded.</p>
      )}
      <p className="text-sm text-muted-foreground">
        {locked
          ? "Shipment details are read-only while this transaction is on hold or cancelled."
          : "The management report uses these saved details. The estimated arrival is entered manually."}
      </p>
    </section>
  );
}

interface ShipmentFormProps {
  saved: Partial<ShipmentDetails>;
  disabled?: boolean;
  advances: boolean;
  onCancel?: () => void;
  onSave: (changes: Partial<ShipmentDetails>) => Promise<void>;
}

function ShipmentForm({ saved, disabled, advances, onCancel, onSave }: ShipmentFormProps) {
  const [shipmentData, setShipmentData] = useState({
    leadTime: saved.lead_time_days?.toString() ?? "",
    trackingNumber: saved.tracking_number ?? "",
    shippedDate: saved.shipped_date ?? "",
    etaDate: saved.eta_date ?? "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const action = advances ? "Confirm shipment" : onCancel ? "Save changes" : "Save shipment details";
  const values: ShipmentDetails = {
    lead_time_days: shipmentData.leadTime ? Number(shipmentData.leadTime) : null,
    tracking_number: shipmentData.trackingNumber === saved.tracking_number
      ? saved.tracking_number
      : shipmentData.trackingNumber.trim() || null,
    shipped_date: shipmentData.shippedDate || null,
    eta_date: shipmentData.etaDate || null,
  };
  // Only send edits. A deliberately cleared value is null, untouched fields stay on the server.
  const changes = Object.fromEntries(
    Object.entries(values).filter(([key, value]) => value !== (saved[key as keyof ShipmentDetails] ?? null)),
  );

  const canSubmit = !disabled && !submitting && !needsRefresh && (advances || Object.keys(changes).length > 0);

  const handleInputChange = (field: keyof typeof shipmentData, value: string) => {
    setShipmentData((current) => ({ ...current, [field]: value }));
    setError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    const leadTime = values.lead_time_days;
    if (leadTime !== null && (!Number.isInteger(leadTime) || leadTime < 0 || leadTime > 36500)) {
      setError("Lead time must be a whole number from 0 to 36,500 days or left blank.");
      return;
    }
    if (values.eta_date && values.shipped_date && values.eta_date < values.shipped_date) {
      setError("Estimated arrival cannot be earlier than the shipped date.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSave(changes);
    } catch (cause) {
      setSubmitting(false);
      const code = cause instanceof Error ? cause.message : "";
      if (code === "shipment_save_unconfirmed" || (cause instanceof ApiError && [404, 405].includes(cause.status))) {
        setNeedsRefresh(true);
        setError("Shipment save could not be confirmed. Copy your edits, refresh this page and check the saved details before trying again.");
        return;
      }
      setError(code === "shipment_confirmation_blocked_by_status"
        ? "This transaction is on hold or cancelled. Refresh to see its current status."
        : code === "eta_before_shipped_date"
          ? "The saved shipment dates changed. Refresh and check the dates before saving."
          : "Could not save the shipment. Check the details and try again.");
    }
  };

  return (
    <form onSubmit={submit} className="space-y-6" aria-busy={submitting}>
      <header className="border-b pb-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Logistics</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          {advances ? "Confirm shipment" : onCancel ? "Edit shipment" : "Shipment details"}
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          {advances
            ? "Record the available carrier details before advancing this transaction."
            : "Save the carrier details without changing the current workflow stage."}
        </p>
      </header>

      <section aria-labelledby="shipment-fields-title" className="overflow-hidden rounded-lg border bg-card shadow-[var(--shadow-card)]">
        <div className="border-b bg-secondary px-5 py-4">
          <h3 id="shipment-fields-title" className="text-base font-semibold text-foreground">Carrier details</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">Fields can be left blank when the carrier has not provided them.</p>
        </div>

        <fieldset disabled={submitting || disabled} className="grid grid-cols-1 gap-5 p-5 sm:p-6 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="leadTime">Lead time</Label>
            <Input
              id="leadTime"
              readOnly={needsRefresh}
              type="number"
              min="0"
              max="36500"
              step="1"
              inputMode="numeric"
              placeholder="Days"
              value={shipmentData.leadTime}
              onChange={(event) => handleInputChange("leadTime", event.target.value)}
              aria-describedby="lead-time-help"
            />
            <p id="lead-time-help" className="text-xs text-muted-foreground">Whole calendar days.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="trackingNumber">Tracking number</Label>
            <Input
              id="trackingNumber"
              readOnly={needsRefresh}
              type="text"
              autoComplete="off"
              maxLength={160}
              placeholder="Carrier reference"
              value={shipmentData.trackingNumber}
              onChange={(event) => handleInputChange("trackingNumber", event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="shippedDate">Shipped date</Label>
            <Input
              id="shippedDate"
              readOnly={needsRefresh}
              type="date"
              value={shipmentData.shippedDate}
              onChange={(event) => handleInputChange("shippedDate", event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="etaDate">Estimated arrival</Label>
            <Input
              id="etaDate"
              readOnly={needsRefresh}
              type="date"
              min={shipmentData.shippedDate || undefined}
              value={shipmentData.etaDate}
              onChange={(event) => handleInputChange("etaDate", event.target.value)}
            />
          </div>
        </fieldset>

        {advances && (
          <div className="flex items-start gap-3 border-t bg-[var(--color-warning-soft)] px-5 py-4 text-[var(--color-warning-foreground)]">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p className="text-sm">Confirming moves the transaction to Shipment &amp; Delivery. Delivery itself remains unconfirmed.</p>
          </div>
        )}
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        {error ? (
          <p role="alert" className="flex-1 text-sm font-medium text-destructive">{error}</p>
        ) : (
          <p className="flex-1 text-sm text-muted-foreground">Review the dates and tracking reference before saving.</p>
        )}
        {onCancel && (
          <Button type="button" variant="outline" size="lg" disabled={disabled || submitting} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="lg" disabled={!canSubmit}>
          {submitting ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Truck aria-hidden="true" />}
          {submitting ? "Saving…" : action}
        </Button>
      </div>
    </form>
  );
}
