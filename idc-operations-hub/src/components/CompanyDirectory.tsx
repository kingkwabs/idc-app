import { useEffect, useState, type ReactNode } from "react";
import { AlertCircle, ArrowRight, ArrowUpRight, ChevronRight, UserRound } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { fetchClientOverview, fetchSupplierOverview } from "../lib/api";
import { formatMoney } from "../lib/money";
import { companyEvents, companyPath, type CompanyData, type CompanyKind } from "./companyData";
import { CompanyFilters, CompanyMark, ContactDetails } from "./CompanyUI";
import { Skeleton } from "./ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

interface Row {
  id: number;
  name: string;
  active_transactions: number;
}

function Preview({ kind, row }: { kind: CompanyKind; row: Row }) {
  const [data, setData] = useState<CompanyData | null>(null);
  const [failed, setFailed] = useState(false);
  const path = companyPath(kind, row.id);

  // The metric list is lightweight. Only request history for an intentional preview.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    let timer: number;
    let cancelled = false;
    const load = () => {
      window.clearTimeout(timer);
      if (!desktop.matches) return;
      timer = window.setTimeout(() => {
        const request = kind === "Client" ? fetchClientOverview(row.id) : fetchSupplierOverview(row.id);
        void request
          .then((result) => {
            if (!cancelled) setData(result);
          })
          .catch(() => {
            if (!cancelled) setFailed(true);
          });
      }, 220);
    };
    load();
    desktop.addEventListener("change", load);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      desktop.removeEventListener("change", load);
    };
  }, [kind, row.id]);
  const company = data && ("client" in data ? data.client : data.supplier);
  const events = data ? companyEvents(data).slice(0, 3) : [];
  return (
    <aside className="hub-panel company-preview" aria-label={kind + " preview"}>
      <Link to={path} className="company-identity">
        <CompanyMark name={row.name} />
        <div className="min-w-0">
          <small>{kind} profile</small>
          <h2>{row.name}</h2>
        </div>
        <span className="company-open">
          <ArrowUpRight size={16} aria-hidden="true" />
        </span>
      </Link>
      {company ? (
        <>
          <p className="flex items-center gap-3 text-sm">
            <UserRound aria-hidden="true" size={17} className="shrink-0 text-muted-foreground" />
            {company.contact_name || "No primary contact"}
          </p>
          <ContactDetails company={company} preview />
          <div className="company-recent">
            <h3>{kind === "Client" ? "Recent transactions" : "Latest quotations"}</h3>
            {events.map((event) => (
              <Link
                key={event.id}
                to={`/transactions/${event.transaction}`}
                state={{ transactionReturnTo: path, transactionBackLabel: company.name }}
              >
                <div className="min-w-0">
                  <strong>{event.title}</strong>
                  <small>{event.date}</small>
                </div>
                <span>{event.amount == null ? "—" : formatMoney(event.amount, event.currency)}</span>
                <ChevronRight size={15} aria-hidden="true" />
              </Link>
            ))}
            {events.length === 0 && (
              <small>{kind === "Client" ? "No transactions yet." : "No quotations yet."}</small>
            )}
          </div>
        </>
      ) : failed ? (
        <p role="status" className="text-muted-foreground">
          Preview unavailable.
        </p>
      ) : (
        <Skeleton className="h-28 w-full" />
      )}
      <Link to={path} className="company-view">
        View {kind.toLowerCase()}
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </aside>
  );
}

interface DirectoryProps<T extends Row> {
  kind: CompanyKind;
  records: T[];
  loading: boolean;
  error: string | null;
  columns: { label: string; value: (item: T) => ReactNode }[];
}

export function CompanyDirectory<T extends Row>({
  kind,
  records,
  loading,
  error,
  columns,
}: DirectoryProps<T>) {
  const navigate = useNavigate();
  const [filters, update] = useState({ query: "", activity: "" });
  const [selected, select] = useState<number | null>(null);
  const query = filters.query.toLowerCase().trim();
  const rows = records.filter(
    (r) =>
      r.name.toLowerCase().includes(query) &&
      (!filters.activity ||
        (filters.activity === "Active" ? r.active_transactions > 0 : r.active_transactions === 0))
  );
  const current = rows.find((r) => r.id === selected) ?? rows[0];
  const plural = kind.toLowerCase() + "s";
  return (
    <div className="hub-grid company-directory" data-preview={!!current}>
      <section className="hub-panel min-w-0" aria-label={kind + " register"} aria-busy={loading}>
        <CompanyFilters
          {...filters}
          update={update}
          heading={kind + " register"}
          count={rows.length}
          searchLabel={"Search " + plural}
          options={["Active", "No active work"]}
        />
        {error ? (
          <div role="alert" className="flex gap-3 py-6 text-destructive">
            <AlertCircle size={19} aria-hidden="true" />
            <div>
              {kind} records could not be loaded<p className="text-sm">{error}</p>
            </div>
          </div>
        ) : loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton className="h-14" key={i} />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div role="status" className="py-12 text-center text-sm text-muted-foreground">
            {records.length ? (
              "No matching " + plural + "."
            ) : (
              <>
                <strong className="block mb-2 text-foreground">No {plural} yet</strong>
                {kind === "Client"
                  ? "Add a client to start linking transactions."
                  : "Add a supplier to begin recording quotes."}
              </>
            )}
          </div>
        ) : (
          <Table className="company-table company-register">
            <caption className="sr-only">{kind} activity and links to full records.</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{kind}</TableHead>
                <TableHead scope="col">Active</TableHead>
                {columns.map((c) => (
                  <TableHead key={c.label} scope="col">
                    {c.label}
                  </TableHead>
                ))}
                <TableHead scope="col">
                  <span className="sr-only">Open {kind.toLowerCase()}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const path = companyPath(kind, r.id);
                return (
                  <TableRow
                    key={r.id}
                    className="cursor-pointer"
                    onClick={(event) => {
                      if (
                        (event.target as HTMLElement).closest("a,button") ||
                        window.getSelection()?.toString()
                      )
                        return;
                      navigate(path);
                    }}
                    onMouseEnter={() => select(r.id)}
                    onFocus={() => select(r.id)}
                    data-current={r === current}
                  >
                    <TableCell>
                      <Link className="company-name" to={path}>
                        <CompanyMark name={r.name} />
                        <span>{r.name}</span>
                      </Link>
                    </TableCell>
                    <TableCell data-label="Active">
                      <span className="company-active" data-active={r.active_transactions > 0}>
                        {r.active_transactions}
                      </span>
                    </TableCell>
                    {columns.map((c) => (
                      <TableCell key={c.label} data-label={c.label}>
                        {c.value(r)}
                      </TableCell>
                    ))}
                    <TableCell>
                      <Link className="company-open" to={path} aria-label={"Open " + r.name}>
                        <ArrowUpRight size={16} aria-hidden="true" />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
      {current && <Preview key={current.id} kind={kind} row={current} />}
    </div>
  );
}
