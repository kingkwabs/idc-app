import { ArrowUpRight, CircleDollarSign, Layers3, Truck } from "lucide-react";
import { Link } from "react-router-dom";
import type { TransactionSummary, TransactionScope } from "../lib/api";
import { formatCalendarDate } from "../lib/dateTime";
import { formatMoney } from "../lib/money";

function Meter({ value, total }: { value: number; total: number }) {
  const percent = total > 0 ? Math.min(100, Math.max(0, (100 * value) / total)) : 0;
  return (
    <div className="kpi-meter" aria-hidden>
      <div style={{ width: percent + "%" }} />
    </div>
  );
}

export function KPICards({
  summary,
  register,
}: {
  summary: TransactionSummary;
  register: (scope: TransactionScope) => string;
}) {
  const {
    active_count: active,
    total_count: total,
    transit_count: transit,
    value_by_currency: values,
  } = summary;
  const first = summary.shipments[0]?.date;
  const money = values[0];
  return (
    <section className="hub-grid dashboard-kpis" aria-label="Transaction summary">
      <Link className="hub-panel" to={register("active")}>
        <h2>
          <Layers3 size={19} />
          Active transactions
          <ArrowUpRight />
        </h2>
        <small>Across {total} transactions</small>
        <strong>{active}</strong>
        <div className="kpi-label">
          <span>{active} active</span>
          <span>{total - active} closed</span>
        </div>
        <Meter value={active} total={total} />
      </Link>
      <Link className="hub-panel" to={register("all")}>
        <h2>
          <CircleDollarSign size={19} />
          Client value
          <ArrowUpRight />
        </h2>
        <small>Orders and quotes {values.length === 1 && "in " + money.currency}</small>
        {values.length ? (
          values.map(({ currency, amount, ordered }) => (
            <div key={currency} className="kpi-amount">
              <strong>{formatMoney(amount, currency)}</strong>
              <div className="kpi-label">
                <span>{formatMoney(ordered, currency)} ordered</span>
                <span>{formatMoney(amount - ordered, currency)} quoted</span>
              </div>
              <Meter value={ordered} total={amount} />
            </div>
          ))
        ) : (
          <strong>—</strong>
        )}
      </Link>
      <Link className="hub-panel" to={register("transit")}>
        <h2>
          <Truck size={19} />
          In transit
          <ArrowUpRight />
        </h2>
        <small>{first ? "Earliest ETA " + formatCalendarDate(first) : "No ETA scheduled"}</small>
        <strong>{transit}</strong>
        <div className="kpi-label">
          <span>{transit} in transit</span>
          <span>{active} active</span>
        </div>
        <Meter value={transit} total={active} />
      </Link>
    </section>
  );
}
