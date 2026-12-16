import { ArrowUpRight, Layers3 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { type ClientMetricOut, type TransactionSummary } from "../lib/api";
import { formatMoney } from "../lib/money";
import { CompanyMark } from "./CompanyUI";

export function ClientSwitcher({
  clientId,
  clients,
  error,
  summary,
}: {
  clientId?: number;
  clients: ClientMetricOut[];
  error: boolean;
  summary?: TransactionSummary;
}) {
  const [, setParams] = useSearchParams();
  const active = clients.filter((c) => c.active_transactions > 0);
  const current = clients.find((c) => c.id === clientId);
  const visible = active.slice(0, 4);
  if (current && !visible.includes(current)) visible.splice(3, 1, current);
  const slots = [...visible.slice(0, 2), undefined, ...visible.slice(2)];
  const values = summary?.value_by_currency || [];

  return (
    <>
      <div className="hub-tabs client-switcher" role="group" aria-label="Filter dashboard by client">
        {slots.map((client) => (
          <button
            key={client?.id ?? "all"}
            aria-pressed={client?.id === clientId}
            onClick={() => setParams(client ? { client_id: String(client.id) } : {})}
          >
            <div className="switcher-main">
              {client ? <CompanyMark name={client.name} /> : <Layers3 size={21} />}
              <div>
                <strong>{client?.name ?? "All clients"}</strong>
                <small>
                  {client?.active_transactions ??
                    (!clientId
                      ? summary?.active_count
                      : active.reduce((n, c) => n + c.active_transactions, 0)) ??
                    "–"}{" "}
                  active
                </small>
              </div>
            </div>
            {client?.id === clientId && values.length === 1 && (
              <div className="switcher-value">
                Client value <b>{formatMoney(values[0].amount, values[0].currency)}</b>
              </div>
            )}
          </button>
        ))}
      </div>
      <div className="client-picker">
        {error ? (
          <span role="alert">Client list unavailable</span>
        ) : (
          <select
            aria-label="Active transactions by client"
            value={clientId || ""}
            onChange={(event) => setParams(event.target.value ? { client_id: event.target.value } : {})}
          >
            <option value="">All clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.active_transactions} active
              </option>
            ))}
          </select>
        )}
        <Link to={clientId ? "/clients/" + clientId : "/clients"}>
          {clientId ? "Client profile" : "Client register"} <ArrowUpRight size={15} />
        </Link>
      </div>
    </>
  );
}

export function ActiveClientsOverview({ clients }: { clients: ClientMetricOut[] }) {
  const active = clients.filter((c) => c.active_transactions > 0).slice(0, 8);
  return (
    <section className="hub-panel client-ranking">
      <h2>
        <Layers3 size={19} /> Active transactions by client
      </h2>
      {active.map((c) => (
        <Link key={c.id} to={"/clients/" + c.id}>
          <div>
            <span>{c.name}</span>
            <b>{c.active_transactions}</b>
          </div>
          <meter
            min={0}
            max={active[0].active_transactions}
            value={c.active_transactions}
            aria-label={c.name + " active transactions"}
          />
        </Link>
      ))}
      {active.length === 0 && <p>No active client work</p>}
      <Link className="queue-link" to="/clients">
        Client register <ArrowUpRight size={16} />
      </Link>
    </section>
  );
}
