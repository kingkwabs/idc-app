import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronRight, ListChecks, Plus } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import {
  fetchClientMetrics,
  type ClientMetricOut,
  fetchTransactionSummary,
  type TransactionScope,
  type TransactionSummary,
} from "../lib/api";
import { formatCalendarDate } from "../lib/dateTime";
import { ActiveClientsOverview, ClientSwitcher } from "./ActiveClientsOverview";
import { HubHero, HubSurface } from "./HubLayout";
import { KPICards } from "./KPICards";
import { TransactionsTable } from "./TransactionsTable";
import { Button } from "./ui/button";
import "../styles/workspace.css";

function registerUrl(clientId?: number, scope: TransactionScope = "all", status?: string) {
  const params = new URLSearchParams();
  if (clientId) params.set("client_id", String(clientId));
  if (scope !== "all") params.set("scope", scope);
  if (status) params.set("status", status);
  return params.size ? "/transactions?" + params : "/transactions";
}

function UpNext({ summary, clientId }: { summary: TransactionSummary; clientId?: number }) {
  const [queue, setQueue] = useState<"shipments" | "approvals">("shipments");
  const shipments = queue === "shipments";
  return (
    <aside className="hub-panel hub-queue">
      <h2>
        <ListChecks size={19} /> Up next
      </h2>
      <div className="queue-toggle">
        <button aria-pressed={shipments} onClick={() => setQueue("shipments")}>
          Shipments <span>{summary.transit_count}</span>
        </button>
        <button aria-pressed={!shipments} onClick={() => setQueue("approvals")}>
          Approvals <span>{summary.approval_count}</span>
        </button>
      </div>
      <p className="queue-caption">{shipments ? "Estimated arrival" : "RFQ received"}</p>
      {summary[queue].map((item) => {
        const [month, day] = formatCalendarDate(item.date, "No date").replace(",", "").split(" ");
        return (
          <Link
            key={item.id}
            className="queue-item"
            to={"/transactions/" + item.id}
            state={{
              transactionReturnTo: clientId ? "/?client_id=" + clientId : "/",
              transactionTab: shipments ? "shipment" : "overview",
            }}
          >
            <time dateTime={item.date || undefined} title={formatCalendarDate(item.date)}>
              {month}
              <b>{day}</b>
            </time>
            <div>
              <strong>{item.description || "Transaction #" + item.id}</strong>
              <span>{item.client}</span>
            </div>
            <ChevronRight size={16} />
          </Link>
        );
      })}
      {!summary[queue].length && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {shipments ? "No shipments in transit" : "No proposals awaiting approval"}
        </p>
      )}
      <Link
        className="queue-link"
        to={shipments ? registerUrl(clientId, "transit") : registerUrl(clientId, "all", "director-approval")}
      >
        View all {queue} <ArrowUpRight size={16} />
      </Link>
    </aside>
  );
}

function Dashboard({ clientId }: { clientId?: number }) {
  const [revision, setRevision] = useState(0);
  const [clients, setClients] = useState<ClientMetricOut[]>();
  const [clientError, setClientError] = useState(false);
  useEffect(() => {
    let current = true;
    void fetchClientMetrics()
      .then(({ items }) => {
        if (!current) return;
        setClients(
          items.sort((a, b) => b.active_transactions - a.active_transactions || a.name.localeCompare(b.name))
        );
        setClientError(false);
      })
      .catch(() => {
        if (current) setClientError(true);
      });
    return () => {
      current = false;
    };
  }, [revision]);
  const [summary, setSummary] = useState<TransactionSummary>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    setError(false);
    void fetchTransactionSummary(clientId)
      .then((response) => {
        if (current) setSummary(response);
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, [clientId, revision]);
  return (
    <>
      <ClientSwitcher
        clientId={clientId}
        clients={clients ?? []}
        error={clientError}
        summary={error ? undefined : summary}
      />
      <HubSurface className="hub-grid dashboard">
        {error ? (
          <div className="hub-panel" role="alert">
            Summary unavailable.{" "}
            <Button variant="outline" onClick={() => setRevision((r) => r + 1)}>
              Retry
            </Button>
          </div>
        ) : summary ? (
          <>
            <KPICards summary={summary} register={(scope) => registerUrl(clientId, scope)} />
            <div className="hub-grid dashboard-side">
              <UpNext summary={summary} clientId={clientId} />
              {!clientId && clients && !clientError && <ActiveClientsOverview clients={clients} />}
            </div>
          </>
        ) : (
          <div className="hub-panel min-h-44" role="status">
            Loading overview…
          </div>
        )}
        <TransactionsTable
          mode="recent"
          clientId={clientId}
          onTransactionChanged={() => setRevision((r) => r + 1)}
        />
      </HubSurface>
    </>
  );
}

export default function TransactionWorkspace({
  mode,
  onCreate,
}: {
  mode: "all" | "recent";
  onCreate: () => void;
}) {
  const all = mode === "all";
  const [params] = useSearchParams();
  const id = Number(params.get("client_id"));
  const clientId = Number.isSafeInteger(id) && id > 0 ? id : undefined;
  const today = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "America/New_York",
  }).format(new Date());
  return (
    <div className={all ? "register-workspace" : "dashboard-workspace"}>
      <HubHero
        title={all ? "Transactions" : "Operations hub"}
        eyebrow={all ? "RFQs and purchase orders" : today}
        artwork={all ? "documents" : "fan"}
        actions={
          <Button onClick={onCreate}>
            <Plus aria-hidden /> New transaction
          </Button>
        }
      />
      {all ? (
        <TransactionsTable mode="all" clientId={clientId} />
      ) : (
        <Dashboard key={clientId} clientId={clientId} />
      )}
    </div>
  );
}
