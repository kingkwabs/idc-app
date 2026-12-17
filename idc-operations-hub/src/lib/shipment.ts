import type { ShipmentDetails } from "./api";
import { formatCalendarDate } from "./dateTime";

const missing = "Not recorded";

export function formatLeadTime(days?: number | null) {
  return days == null ? missing : `${days} ${days === 1 ? "day" : "days"}`;
}

export function shipmentFields(shipment: Partial<ShipmentDetails>): [label: string, value: string][] {
  return [
    ["Shipped date", formatCalendarDate(shipment.shipped_date, missing)],
    ["Estimated arrival", formatCalendarDate(shipment.eta_date, missing)],
    ["Tracking number", shipment.tracking_number || missing],
    ["Lead time", formatLeadTime(shipment.lead_time_days)],
  ];
}
