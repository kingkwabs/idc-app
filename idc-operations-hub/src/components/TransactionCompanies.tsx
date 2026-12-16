import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Building2, Link2, Warehouse } from "lucide-react";

import { getTransactionSuppliers, type SupplierOut } from "../lib/api";
import { Button } from "./ui/button";

interface TransactionCompaniesProps {
  transactionId: number;
  clientId: number;
  clientName: string | null;
  onLinkSupplier: () => void;
}

function CompanyLink({ kind, id, name }: { kind: "Client" | "Supplier"; id: number; name: string }) {
  const client = kind === "Client";
  const Icon = client ? Building2 : Warehouse;
  return (
    <Link className="tx-company" to={`/${client ? "clients" : "suppliers"}/${id}`}>
      <span className={client ? "bg-[#f9ecd8]" : "bg-[#e7edf1]"}><Icon aria-hidden size={21} /></span>
      <div>
        <p className="text-xs text-muted-foreground">{kind}</p>
        <p className="font-medium">{name}</p>
      </div>
      <ArrowUpRight aria-hidden size={16} />
    </Link>
  );
}

export function TransactionCompanies({ transactionId, clientId, clientName, onLinkSupplier }: TransactionCompaniesProps) {
  const [suppliers, setSuppliers] = useState<SupplierOut[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void getTransactionSuppliers(transactionId).then(
      ({ items }) => { if (!cancelled) setSuppliers(items); },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, [transactionId, attempt]);

  return (
    <section className="hub-panel tx-companies" aria-labelledby="tx-companies-title">
      <h2 id="tx-companies-title" className="tx-heading"><Link2 aria-hidden />Linked companies</h2>
      <div className="mt-3 divide-y">
        <CompanyLink kind="Client" id={clientId} name={clientName ?? `Client #${clientId}`} />
        {failed ? (
          <div className="flex flex-wrap items-center gap-2 pt-3 text-sm" role="alert">
            Could not load suppliers.
            <Button size="sm" variant="outline" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>
              Try again
            </Button>
          </div>
        ) : !suppliers ? (
          <p className="pt-4 text-sm text-muted-foreground" role="status">Loading suppliers…</p>
        ) : suppliers.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 text-sm">
            <span className="text-muted-foreground">No suppliers linked</span>
            <Button variant="outline" size="sm" onClick={onLinkSupplier}>
              Link supplier <ArrowUpRight aria-hidden />
            </Button>
          </div>
        ) : suppliers.map(({ id, name }) => <CompanyLink key={id} kind="Supplier" id={id} name={name} />)}
      </div>
    </section>
  );
}
