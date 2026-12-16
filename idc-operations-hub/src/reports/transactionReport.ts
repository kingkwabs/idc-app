import type { TransactionReport } from "../lib/api";
import { clientCurrencies, formatAmountWithCurrency, supplierCurrency } from "../lib/clientCurrency";
import { formatCalendarDate, formatEasternDateTime } from "../lib/dateTime";
import { formatLeadTime, shipmentFields } from "../lib/shipment";
import { getWorkflowStatusLabel } from "../lib/workflowStatus";

const missing = "Not recorded";

function money(value?: number | null, currency: string | null = "USD") {
  if (value == null) return missing;
  return formatAmountWithCurrency(value, currency);
}

function invoiceLabel(report: TransactionReport) {
  const status = report.quickbooks_invoice_status;
  const number = report.quickbooks_invoice_number;
  if (status === "unknown") return "Needs reconciliation";
  if (status === "pending") return "Pending";
  if (status === "failed") return "Failed";
  if (report.has_invoice_id || number || report.invoiced_at || status === "succeeded") {
    return [number ? `#${number}` : "Created", report.invoiced_at && formatEasternDateTime(report.invoiced_at)]
      .filter(Boolean).join(" · ");
  }
  return "No invoice recorded";
}

export interface ReportSection {
  title: string;
  fields: [label: string, value: string][];
  note?: string;
}

export interface ReportTable {
  title: string;
  columns: string[];
  rows: string[][];
}

// Keep the preview, print view and downloadable PDF on the same saved values and labels.
export function describeReport(report: TransactionReport) {
  const currency = clientCurrencies(report.client_quote_currency);
  const margin = currency.po ? report.estimated_margin : null;
  const sections: ReportSection[] = [
    {
      title: "Order references",
      fields: [
        ["RFQ number", report.rfq_number || missing],
        ["RFQ received", formatCalendarDate(report.date_received, missing)],
        ["Client PO number", report.client_po_number || missing],
        ["Supplier PO number", report.supplier_po_number || missing],
      ],
    },
    {
      title: "Shipment and delivery",
      fields: shipmentFields(report),
    },
    {
      title: "Financial summary",
      fields: [
        ["Client quote", money(report.client_quote_amount, currency.quote)],
        ["Client PO amount", money(report.client_po_amount, currency.po)],
        ["Supplier PO amount", money(report.supplier_po_amount)],
        ["Associated costs", money(report.associated_costs_total)],
        ["Estimated margin", margin == null ? "Unavailable" : money(margin)],
        ["QuickBooks invoice", invoiceLabel(report)],
      ],
      note: margin == null
        ? "Margin requires both PO amounts in USD."
        : "Estimated margin is the client PO less the supplier PO and all associated costs.",
    },
  ];

  const tables: ReportTable[] = [];
  if (report.quotes.length) {
    tables.push({
      title: "Supplier quotes",
      columns: ["Supplier", "Lead time", "Quoted amount"],
      rows: report.quotes.map((quote) => [
        quote.supplier_name || missing, formatLeadTime(quote.lead_time_days), money(quote.amount, supplierCurrency(quote.currency)),
      ]),
    });
  }
  if (report.costs.length) {
    tables.push({
      title: "Associated cost details",
      columns: ["Description", "Status", "Amount"],
      rows: report.costs.map((cost) => [
        cost.description, cost.status.charAt(0).toUpperCase() + cost.status.slice(1), money(cost.amount),
      ]),
    });
  }

  return {
    title: `Transaction #${report.id}`,
    filename: `IDC-Transaction-${report.id}-${report.generated_at.slice(0, 10)}.pdf`,
    generated: formatEasternDateTime(report.generated_at),
    client: report.client_name,
    status: getWorkflowStatusLabel(report.status),
    description: report.item_description || "No description recorded.",
    suppliers: report.suppliers.join(", ") || "None linked",
    documents: `${report.document_count} ${report.document_count === 1 ? "document" : "documents"} on file`,
    sections,
    tables,
  };
}

export type ReportView = ReturnType<typeof describeReport>;
