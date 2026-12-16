import { useEffect, useState } from "react";
import { ArrowLeft, CircleDollarSign, FileText, Pencil, RefreshCw } from "lucide-react";
import { Link, useLocation, useParams } from "react-router-dom";
import { toast } from "sonner";
import { fetchClientOverview, fetchSupplierOverview, updateClient, updateSupplier } from "../lib/api";
import { formatMoney } from "../lib/money";
import {
  companyEvents,
  companyPath,
  type CompanyEvent,
  type CompanyData,
  type CompanyKind,
} from "./companyData";
import { CompanyHistory } from "./CompanyHistory";
import { CompanyContactCard, CurrencyValues } from "./CompanyUI";
import { ClientForm } from "./ClientForm";
import { SupplierForm } from "./SupplierForm";
import { EntryDialog } from "./EntryDialog";
import { HubHero, HubSurface } from "./HubLayout";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";

function ValueHistory({ events, name, client }: { events: CompanyEvent[]; name: string; client: boolean }) {
  const { pathname } = useLocation();
  const [selection, setSelection] = useState("");
  const [highlight, setHighlight] = useState<number | null>(null);
  const amounts = events.filter((event) => event.amount != null);
  const currencies = Array.from(new Set(amounts.map((event) => event.currency)));
  const currency = currencies.includes(selection) ? selection : currencies[0];
  const entries = amounts
    .filter((event) => event.currency === currency)
    .slice(0, 12)
    .reverse();
  if (!entries.length) return null;
  const latest = entries.at(-1);
  const peak = Math.max(...entries.map((event) => Math.abs(event.amount)), 0.01);
  return (
    <div className="company-chart">
      <div>
        <span>{client ? "Value by RFQ" : "Quotation history"}</span>
        {currencies.length === 1 ? (
          <small>{currency}</small>
        ) : (
          <select
            aria-label="Chart currency"
            value={currency}
            onChange={(e) => {
              setSelection(e.target.value);
              setHighlight(null);
            }}
          >
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
      </div>
      <div className="company-bars" onMouseLeave={() => setHighlight(null)} onBlur={() => setHighlight(null)}>
        {entries.map((event, i) => {
          const value = formatMoney(event.amount, event.currency);
          const label = [event.title, event.date, value].join(" · ");
          const selected = highlight === null ? event === latest : i === highlight;
          return (
            <Link
              key={event.id}
              to={`/transactions/${event.transaction}`}
              state={{ transactionReturnTo: pathname, transactionBackLabel: name }}
              aria-label={label}
              title={label}
              onFocus={() => setHighlight(i)}
              onMouseEnter={() => setHighlight(i)}
              data-highlight={selected}
            >
              <span style={{ height: Math.max(2, (Math.abs(event.amount) * 100) / peak) + "%" }}>
                {selected && <b>{value}</b>}
              </span>
            </Link>
          );
        })}
      </div>
      <div>
        <small>{entries[0].date}</small>
        {entries.length > 1 && <small>{latest.date}</small>}
      </div>
    </div>
  );
}

function CompanySummary({ data }: { data: CompanyData }) {
  const client = "client" in data;
  const events = companyEvents(data);
  const latest = events[0];
  const stats = client
    ? [
        ["Transactions", data.summary.transactions],
        ["Active", data.summary.active_transactions],
        ["Completed", data.summary.completed_transactions],
      ]
    : [
        ["Sourcing records", data.summary.sourcing_records],
        ["Active", data.summary.active_transactions],
        ["Quotations", data.summary.quotes],
      ];
  return (
    <section
      className="hub-panel company-summary"
      aria-label={(client ? "Client" : "Supplier") + " activity summary"}
    >
      <div>
        <h2>
          {client ? (
            <CircleDollarSign size={20} aria-hidden="true" />
          ) : (
            <FileText size={20} aria-hidden="true" />
          )}
          {client ? "Recorded client value" : "Latest quotation"}
        </h2>
        <div className="company-number">
          {client ? (
            <CurrencyValues totals={data.summary.value_by_currency} />
          ) : latest ? (
            formatMoney(latest.amount, latest.currency)
          ) : (
            "No quotation yet"
          )}
        </div>
        <small>
          {client
            ? "Orders and proposals by currency"
            : latest
            ? latest.title + " · " + latest.date
            : "No quotes recorded"}
        </small>
        <dl>
          {stats.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <ValueHistory name={client ? data.client.name : data.supplier.name} client={client} events={events} />
    </section>
  );
}

function LoadedCompany({ initial }: { initial: CompanyData }) {
  const [data, setData] = useState(initial);
  const [editing, edit] = useState(false);
  const [busy, setBusy] = useState(false);
  const client = "client" in data;
  const company = client ? data.client : data.supplier;
  const kind = client ? "Client" : "Supplier";
  const action = client ? "Edit client" : "Edit supplier";
  const art = client ? "city" : "ship";
  const close = () => edit(false);
  const saved = (updated: CompanyData) => {
    setData(updated);
    const name = "client" in updated ? updated.client.name : updated.supplier.name;
    toast.success(kind + " record updated", { description: name + "'s profile changes were saved." });
  };
  return (
    <>
      <HubHero
        title={company.name}
        artwork={art}
        eyebrow={
          <Link className="company-back" to={companyPath(kind)}>
            <ArrowLeft size={16} aria-hidden="true" />
            {kind}s
          </Link>
        }
        actions={
          <Button type="button" aria-label={action} onClick={() => edit(true)}>
            <Pencil aria-hidden="true" />
            {action}
          </Button>
        }
      />
      <HubSurface>
        <div className="hub-grid company-detail">
          <CompanySummary data={data} />
          <CompanyContactCard kind={kind} company={company}>
            {!client && (
              <div className="mt-3 text-sm">
                <span className="text-muted-foreground">Category · </span>
                {data.supplier.category || "Not recorded"}
              </div>
            )}
          </CompanyContactCard>
          <CompanyHistory data={data} />
        </div>
      </HubSurface>
      <EntryDialog
        open={editing}
        busy={busy}
        onCancel={close}
        title={action}
        artwork={art}
        description={"Update the " + kind.toLowerCase() + " record and contact details."}
      >
        {client ? (
          <ClientForm
            mode="edit"
            initialClient={data.client}
            onSubmittingChange={setBusy}
            onCancel={close}
            onSuccess={close}
            onSubmit={async (payload) => saved({ ...data, client: await updateClient(company.id, payload) })}
          />
        ) : (
          <SupplierForm
            mode="edit"
            initialSupplier={data.supplier}
            onSubmittingChange={setBusy}
            onCancel={close}
            onSuccess={close}
            onSubmit={async (payload) =>
              saved({ ...data, supplier: await updateSupplier(company.id, payload) })
            }
          />
        )}
      </EntryDialog>
    </>
  );
}

function LoadRecord({ kind, id, retry }: { kind: CompanyKind; id: number; retry: () => void }) {
  const [data, setData] = useState<CompanyData | null>(null);
  const [error, setError] = useState("");
  const valid = Number.isInteger(id) && id > 0;
  useEffect(() => {
    if (!valid) return;
    let cancelled = false;
    const pending = kind === "Client" ? fetchClientOverview(id) : fetchSupplierOverview(id);
    void pending
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((reason) => {
        if (cancelled) return;
        const message = reason instanceof Error ? reason.message : "Unable to load record.";
        setError(
          message.endsWith("_not_found") ? "This " + kind.toLowerCase() + " record was not found." : message,
        );
      });
    return () => {
      cancelled = true;
    };
  }, [kind, id, valid]);
  if (data) return <LoadedCompany initial={data} />;
  const failed = !valid || error;
  return (
    <>
      <HubHero
        title={kind + (failed ? " record unavailable" : " record")}
        eyebrow={
          <Link className="company-back" to={companyPath(kind)}>
            <ArrowLeft size={16} aria-hidden="true" />
            {kind}s
          </Link>
        }
        artwork={kind === "Client" ? "city" : "ship"}
      />
      <HubSurface>
        {failed ? (
          <section className="hub-panel" role="alert">
            <p className="text-sm text-destructive">
              {error || "This " + kind.toLowerCase() + " link is invalid."}
            </p>
            <Button type="button" variant="outline" className="mt-4" onClick={retry}>
              <RefreshCw aria-hidden="true" />
              Retry
            </Button>
          </section>
        ) : (
          <div aria-busy="true" className="hub-panel space-y-5">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        )}
      </HubSurface>
    </>
  );
}

export function CompanyRecord({ kind }: { kind: CompanyKind }) {
  const { id } = useParams();
  const [revision, setRevision] = useState(0);
  return (
    <LoadRecord
      key={kind + ":" + id + ":" + revision}
      kind={kind}
      id={Number(id)}
      retry={() => setRevision((v) => v + 1)}
    />
  );
}
