import type { ClientOverview, SupplierOverview } from "../lib/api";
import { formatCalendarDate, formatEasternDate, parseApiTimestamp } from "../lib/dateTime";

export type CompanyKind = "Client" | "Supplier";
export type CompanyData = ClientOverview | SupplierOverview;

export function companyPath(kind: CompanyKind, id?: number) {
  return "/" + kind.toLowerCase() + "s" + (id === undefined ? "" : "/" + id);
}

export interface CompanyEvent {
  id: number;
  transaction: number;
  title: string;
  date: string;
  amount: number | null;
  currency: string;
}

// Client history is already sorted by RFQ date. Supplier quotes can arrive out of
// order relative to their RFQs, and a single RFQ can have several revisions.
export function companyEvents(data: CompanyData): CompanyEvent[] {
  if ("client" in data) {
    return data.items.map((item) => ({
      id: item.transaction_id,
      transaction: item.transaction_id,
      title: item.item_description || item.rfq_number || "Description not recorded",
      date: formatCalendarDate(item.date_received),
      amount: item.amount ?? null,
      currency: item.currency?.trim().toUpperCase() || "USD",
    }));
  }
  return data.items
    .flatMap((item) =>
      item.quotes.map((quote) => ({
        id: quote.id,
        transaction: item.transaction_id,
        title: item.item_description || item.rfq_number || "Description not recorded",
        date: formatEasternDate(quote.created_at),
        timestamp: parseApiTimestamp(quote.created_at).getTime(),
        amount: quote.amount,
        currency: quote.currency?.trim().toUpperCase() || "USD",
      })),
    )
    .sort((a, b) => b.timestamp - a.timestamp || b.id - a.id);
}
