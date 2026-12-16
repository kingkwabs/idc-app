import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight, Info, LoaderCircle, Package, Pencil, Truck } from "lucide-react";
import { toast } from "sonner";

import { getShipment, type ShipmentDetails } from "../lib/api";
import { shipmentFields } from "../lib/shipment";
import { getCanonicalWorkflowStatus, shipmentConfirmationAdvances } from "../lib/workflowStatus";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

interface ShipmentTabProps {
  transactionId: number;
  status?: string | null;
  disabled?: boolean;
  onSave: (changes: Partial<ShipmentDetails>) => Promise<ShipmentDetails>;
  onOpen?: () => void;
}

export function ShipmentTab({ transactionId, status, disabled, onSave, onOpen }: ShipmentTabProps) {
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

  const stage = getCanonicalWorkflowStatus(status);
  const locked = stage === "on-hold" || stage === "cancelled";
  // A manually advanced workflow can reach delivery without a shipment record.
  const exists = Object.keys(saved).length > 0;
  if (onOpen) {
    return (
      <section aria-labelledby="shipment-title" className="tx-shipment">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="tx-heading" id="shipment-title"><Truck aria-hidden />Shipment</h2>
          <Button variant="ghost" size="sm" onClick={onOpen}>
            {exists || locked ? "View shipment" : "Add shipment"} <ArrowUpRight aria-hidden />
          </Button>
        </header>
        {exists ? <ShipmentSummary record={saved} /> : (
          <div className="tx-dispatch">
            <p className="max-w-[58%] font-medium">No shipment details recorded.</p>
            <img src="/hub/ship.svg" alt="" />
          </div>
        )}
      </section>
    );
  }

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
    <section aria-labelledby="shipment-title" className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="shipment-title" className="tx-heading"><Truck aria-hidden />Shipment details</h3>
        {!locked && (
          <Button variant="outline" disabled={disabled} onClick={() => setEditing(true)}>
            <Pencil aria-hidden /> Edit shipment
          </Button>
        )}
      </header>
      {exists ? <ShipmentSummary record={saved} /> : <p className="text-sm">No shipment details recorded.</p>}
      <p className="text-sm text-muted-foreground">
        {locked
          ? "Shipment details are read-only while this transaction is on hold or cancelled."
          : "The management report uses these saved details. The estimated arrival is entered manually."}
      </p>
    </section>
  );
}

function ShipmentSummary({ record }: { record: Partial<ShipmentDetails> }) {
  const [shipped, eta, tracking, lead] = shipmentFields(record);
  return (
    <div className="tx-shipment-summary">
      <div className="tx-dispatch">
        <dl>
          <dt>{eta[0]}</dt>
          <dd>{eta[1]}</dd>
          <dt className="sr-only">{tracking[0]}</dt>
          <dd className="flex items-center gap-2 text-sm">
            <Package aria-hidden className="size-4 shrink-0" />{tracking[1]}
          </dd>
        </dl>
        <img src="/hub/ship.svg" alt="" />
      </div>
      <dl className="flex flex-wrap justify-between gap-3 text-sm">
        {[shipped, lead].map(([label, value]) => (
          <div className="flex flex-wrap gap-x-2" key={label}>
            <dt>{label}</dt><dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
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
  const action = advances ? "Confirm shipment" : onCancel ? "Save changes" : "Save shipment details";
  const values: ShipmentDetails = {
    lead_time_days: shipmentData.leadTime ? Number(shipmentData.leadTime) : null,
    tracking_number: shipmentData.trackingNumber.trim() || null,
    shipped_date: shipmentData.shippedDate || null,
    eta_date: shipmentData.etaDate || null,
  };
  // Only send edits. A deliberately cleared value is null, untouched fields stay on the server.
  const changes = Object.fromEntries(
    Object.entries(values).filter(([key, value]) => value !== (saved[key as keyof ShipmentDetails] ?? null)),
  );

  const handleInputChange = (field: keyof typeof shipmentData, value: string) => {
    setShipmentData((current) => ({ ...current, [field]: value }));
    setError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || disabled) return;
    if (values.eta_date && values.shipped_date && values.eta_date < values.shipped_date) {
      setError("Estimated arrival cannot be earlier than the shipped date.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSave(changes);
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "";
      setError(code === "shipment_confirmation_blocked_by_status"
        ? "This transaction is on hold or cancelled. Refresh to see its current status."
        : code === "eta_before_shipped_date"
          ? "The saved shipment dates changed. Refresh and check the dates before saving."
          : "Could not save the shipment. Check the details and try again.");
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" aria-busy={submitting}>
      <header>
        <h3 className="text-base font-semibold">{onCancel ? "Edit shipment" : "Shipment details"}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter the details you have. Leave unknown fields blank.
        </p>
      </header>
      <section aria-label="Carrier details" className="overflow-hidden rounded-lg border bg-card">
        <fieldset disabled={submitting || disabled} className="grid grid-cols-1 gap-5 p-5 sm:p-6 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="leadTime">Lead time</Label>
            <Input
              id="leadTime"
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
              type="date"
              value={shipmentData.shippedDate}
              onChange={(event) => handleInputChange("shippedDate", event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="etaDate">Estimated arrival</Label>
            <Input
              id="etaDate"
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

      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        {onCancel && <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>Cancel</Button>}
        <Button type="submit" disabled={disabled || submitting || (!advances && !Object.keys(changes).length)}>
          {submitting ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Truck aria-hidden />}
          {submitting ? "Saving…" : action}
        </Button>
      </div>
    </form>
  );
}
