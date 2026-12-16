import { useMemo } from "react";
import type { ClientMetricOut } from "../lib/api";
import { CompanyMetrics } from "./CompanyMetrics";
import { CurrencyValues } from "./CompanyUI";

export function ClientKPICards({ clients, loading }: { clients: ClientMetricOut[]; loading: boolean }) {
  const totals = useMemo(() => {
    const values = new Map<string, number>();
    let active = 0;
    let completed = 0;
    for (const client of clients) {
      active += client.active_transactions;
      completed += client.completed_transactions;
      for (const { currency, amount } of client.value_by_currency)
        values.set(currency, (values.get(currency) ?? 0) + amount);
    }
    const amounts = Array.from(values, ([currency, amount]) => ({ currency, amount })).sort((a, b) =>
      a.currency.localeCompare(b.currency),
    );
    const volume =
      amounts.length === 1
        ? clients
            .flatMap((c) => c.value_by_currency.map((v) => v.amount))
            .sort((a, b) => a - b)
            .slice(-12)
        : undefined;
    return { amounts, volume, active, completed };
  }, [clients]);

  return (
    <CompanyMetrics
      kind="Client"
      records={clients}
      count={clients.length}
      loading={loading}
      amount={<CurrencyValues totals={totals.amounts} />}
      volume={totals.volume}
      activity={totals.active}
      base={totals.active + totals.completed}
    />
  );
}
