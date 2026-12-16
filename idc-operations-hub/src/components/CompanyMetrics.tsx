import { Activity, CircleDollarSign, Users, Warehouse } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import type { CompanyKind } from "./companyData";
import { CompanyMark } from "./CompanyUI";
import { Skeleton } from "./ui/skeleton";

interface Props {
  kind: CompanyKind;
  records: { name: string; id: number }[];
  loading: boolean;
  count: number;
  amount: ReactNode;
  volume?: number[];
  activity: number;
  base: number;
}

export function CompanyMetrics({ kind, records, loading, count, amount, volume, activity, base }: Props) {
  const client = kind === "Client";
  const share = base ? Math.round((activity * 100) / base) : null;
  const max = volume ? Math.max(1, ...volume) : 1;
  const metrics = [
    {
      icon: client ? Users : Warehouse,
      label: kind + " records",
      value: count,
      hint: client ? "Registered accounts" : "Registered vendors",
      graphic: (
        <div className="company-marks">
          {records.slice(0, 4).map((p) => (
            <CompanyMark key={p.id} name={p.name} />
          ))}
          {count > 4 && <span className="company-mark">+{count - 4}</span>}
        </div>
      ),
    },
    {
      icon: CircleDollarSign,
      label: client ? "Recorded client value" : "Supplier PO value",
      value: amount,
      hint: client ? "Orders and proposals by currency" : "Across all supplier orders",
      graphic:
        volume && volume.length > 1 ? (
          <div className="company-volume" title="Highest recorded client values">
            {volume.map((value, i) => (
              <i key={i} style={{ height: Math.max(3, (value / max) * 100) + "%" }} />
            ))}
          </div>
        ) : null,
    },
    {
      icon: Activity,
      label: client ? "Active transactions" : "Engaged suppliers",
      value: activity,
      hint: client ? "Of " + base + " active and completed" : "Linked to active work",
      graphic:
        share !== null ? (
          <div className="company-dial" style={{ "--company-share": share + "%" } as CSSProperties}>
            {share}%
          </div>
        ) : null,
    },
  ];
  return (
    <dl className="hub-grid company-metrics" aria-label={kind + " summary"} aria-busy={loading}>
      {metrics.map(({ icon: Icon, label, value, hint, graphic }) => (
        <div key={label} className="hub-panel">
          <dt>
            <Icon size={19} aria-hidden="true" />
            {label}
          </dt>
          <dd>
            {loading ? (
              <Skeleton className="h-10 w-24" />
            ) : (
              <>
                <div>
                  <div className="company-number">{value}</div>
                  <small>{hint}</small>
                </div>
                {graphic}
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
