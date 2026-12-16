import type { SupplierMetricOut, SupplierSummary } from "../lib/api";
import { formatMoney } from "../lib/money";
import { CompanyMetrics } from "./CompanyMetrics";

interface SupplierKPICardsProps {
  summary: SupplierSummary | null;
  loading: boolean;
  suppliers: SupplierMetricOut[];
}

export function SupplierKPICards({ summary, loading, suppliers }: SupplierKPICardsProps) {
  return (
    <CompanyMetrics
      kind="Supplier"
      records={suppliers}
      count={summary?.total_suppliers ?? 0}
      loading={loading}
      amount={summary ? formatMoney(summary.total_spend, "USD") : "Unavailable"}
      activity={summary?.engaged_suppliers ?? 0}
      base={summary?.total_suppliers ?? 0}
    />
  );
}
