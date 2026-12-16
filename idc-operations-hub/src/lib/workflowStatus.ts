export interface WorkflowStep {
  id: string;
  label: string;
  description: string;
}

export const WORKFLOW_STEPS: WorkflowStep[] = [
  { id: "rfq-from-client", label: "RFQ from Client", description: "Client submits RFQ" },
  { id: "rfqs-to-suppliers", label: "Send RFQs to Suppliers", description: "RFQs sent to suppliers" },
  { id: "receive-supplier-quotes", label: "Receive Quotations", description: "Collect supplier quotations" },
  { id: "prepare-proposal", label: "Prepare Proposal", description: "Draft proposal for client" },
  { id: "director-approval", label: "Director Approval", description: "Company directors approve proposal" },
  { id: "proposal-sent-client", label: "Approved Proposal Sent", description: "Approved proposal shared with client" },
  { id: "client-draft-po", label: "Client Draft PO", description: "Client provides draft PO" },
  { id: "po-to-suppliers", label: "PO to Suppliers", description: "Prepare PO and send to suppliers" },
  { id: "client-confirmed-po", label: "Client Confirmed PO", description: "Client provides confirmed PO" },
  { id: "commercial-arrangements", label: "Commercial Arrangements", description: "Complete commercial arrangements" },
  { id: "leadtime-shipping-arrangement", label: "Leadtime & Shipping Arrangement", description: "Plan leadtime and shipping" },
  { id: "shipment-clearance-delivery", label: "Shipment & Delivery", description: "Shipment, clearance, and delivery" },
  { id: "delivery-docs-submitted", label: "Delivery Docs Submitted", description: "Delivery documents submitted" },
  { id: "payment-received", label: "Payment Received", description: "Client payment received" },
  { id: "loans-cleared", label: "Loans Cleared", description: "Bank loans on transaction cleared" },
];

export const MANUAL_WORKFLOW_STATUSES: WorkflowStep[] = [
  ...WORKFLOW_STEPS,
  { id: "on-hold", label: "On Hold", description: "Workflow is paused" },
  { id: "cancelled", label: "Cancelled", description: "Transaction is cancelled" },
];

const STATUS_BY_ID = new Map(MANUAL_WORKFLOW_STATUSES.map(status => [status.id, status]));
const STATUS_BY_LABEL = new Map(MANUAL_WORKFLOW_STATUSES.map(step => [step.label.toLowerCase(), step.id]));

export function getCanonicalWorkflowStatus(status?: string | null): string {
  // Imported stages are free text. "Awaiting payment" must never become "Payment Received".
  const value = status?.trim();
  if (!value) return WORKFLOW_STEPS[0].id;
  const normalized = value.toLowerCase();
  if (STATUS_BY_ID.has(normalized)) return normalized;
  return STATUS_BY_LABEL.get(normalized) ?? value;
}

export function getWorkflowStepIndex(status?: string | null): number {
  const canonicalStatus = getCanonicalWorkflowStatus(status);
  return WORKFLOW_STEPS.findIndex(step => step.id === canonicalStatus);
}

export function shipmentConfirmationAdvances(status?: string | null): boolean {
  const stage = status?.trim().toLowerCase();
  if (!stage) return true;
  const index = WORKFLOW_STEPS.findIndex(step => step.id === stage);
  return index >= 0 && index < getWorkflowStepIndex("shipment-clearance-delivery");
}

export function getWorkflowStatusLabel(status?: string | null): string {
  if (!status) return WORKFLOW_STEPS[0].label;
  const canonicalStatus = getCanonicalWorkflowStatus(status);
  return STATUS_BY_ID.get(canonicalStatus)?.label ?? status;
}

export function getWorkflowStatusDescription(status?: string | null): string {
  if (!status) return WORKFLOW_STEPS[0].description;
  const canonicalStatus = getCanonicalWorkflowStatus(status);
  return STATUS_BY_ID.get(canonicalStatus)?.description ?? "Custom status";
}

export function getWorkflowStatusBadgeClass(status?: string | null): string {
  const canonicalStatus = getCanonicalWorkflowStatus(status);
  if (canonicalStatus === "cancelled") return "border-destructive/30 bg-[var(--color-destructive-soft)] text-destructive";
  if (canonicalStatus === "on-hold") return "border-[var(--idc-amber)] bg-[var(--color-warning-soft)] text-[var(--color-warning-foreground)]";
  if (canonicalStatus === "loans-cleared") return "border-[var(--color-success)] bg-[var(--color-success-soft)] text-foreground";
  if (canonicalStatus === "payment-received" || canonicalStatus === "delivery-docs-submitted") {
    return "border-[var(--color-success)] bg-[var(--color-success-soft)] text-foreground";
  }
  if (canonicalStatus === "shipment-clearance-delivery" || canonicalStatus === "leadtime-shipping-arrangement") {
    return "border-[var(--color-info)] bg-[var(--color-info-soft)] text-foreground";
  }
  return "border-[var(--color-accent-border)] bg-accent text-accent-foreground";
}
