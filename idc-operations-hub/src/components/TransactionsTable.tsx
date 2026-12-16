import { Fragment, useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ListFilter,
  Search,
  History,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Edit,
  Eye,
  MoreHorizontal,
} from "lucide-react";
import { Link, useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import {
  fetchClients,
  fetchTransactions,
  fetchTransactionYears,
  getBulkTransactionSuppliers,
  updateTransaction,
  type TransactionOut,
  type TransactionScope,
  type TransactionYearCount,
} from "../lib/api";
import { formatCalendarDate } from "../lib/dateTime";
import { formatMoney } from "../lib/money";
import { CompanyMark } from "./CompanyUI";
import { HubSurface } from "./HubLayout";
import {
  MANUAL_WORKFLOW_STATUSES,
  getCanonicalWorkflowStatus,
  getWorkflowStatusBadgeClass,
  getWorkflowStatusLabel,
} from "../lib/workflowStatus";
import { ManualStatusChangeModal } from "./ManualStatusChangeModal";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";

const scopes: { id: TransactionScope; label: string }[] = [
  { id: "all", label: "All transactions" },
  { id: "active", label: "Active" },
  { id: "transit", label: "In transit" },
  { id: "hold", label: "On hold" },
  { id: "closed", label: "Closed" },
];

const UNDATED_YEAR_KEY = "undated";

type SortKey = "date" | "amount" | "client";
type SortDirection = "asc" | "desc";

function getStatusBadge(status: string) {
  return (
    <Badge
      className={`${getWorkflowStatusBadgeClass(status)} max-w-48 whitespace-normal text-center leading-4`}
    >
      {getWorkflowStatusLabel(status)}
    </Badge>
  );
}

function formatPercent(value: number | null | undefined) {
  return value == null || Number.isNaN(value) ? "—" : `${value.toFixed(1)}%`;
}

function formatRfqDate(value: string | null | undefined) {
  return formatCalendarDate(value, "—");
}

function getTransactionYearKey(transaction: TransactionOut): string {
  const year = transaction.date_received?.slice(0, 4);
  return year && /^\d{4}$/.test(year) ? year : UNDATED_YEAR_KEY;
}

function groupTransactionsByYear(transactions: TransactionOut[]) {
  const groups = new Map<string, TransactionOut[]>();
  transactions.forEach((transaction) => {
    const key = getTransactionYearKey(transaction);
    const items = groups.get(key);
    if (items) items.push(transaction);
    else groups.set(key, [transaction]);
  });
  return Array.from(groups, ([key, items]) => ({ key, items }));
}

function SuppliersBadges({ suppliers }: { suppliers: string[] }) {
  const visible = suppliers.slice(0, 2);
  const remaining = suppliers.length - visible.length;

  if (suppliers.length === 0) return <span className="text-muted-foreground">—</span>;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visible.map((supplier) => (
        <Badge key={supplier} variant="secondary">
          {supplier}
        </Badge>
      ))}
      {remaining > 0 && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="outline" className="cursor-help">
                +{remaining}
              </Badge>
            </TooltipTrigger>
            <TooltipContent>
              <div className="max-w-xs text-sm">{suppliers.join(", ")}</div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </div>
  );
}

interface TransactionsTableProps {
  clientId?: number;
  mode?: "recent" | "all";
  onTransactionChanged?: () => void;
}

export function TransactionsTable({
  mode = "recent",
  clientId,
  onTransactionChanged,
}: TransactionsTableProps) {
  const [selectedTransaction, setSelectedTransaction] = useState<TransactionOut | null>(null);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [rows, setRows] = useState<TransactionOut[]>([]);
  const [clients, setClients] = useState<Map<number, string>>(new Map());
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const register = mode === "all";
  const [financials, setFinancials] = useState(false);
  const [counts, setCounts] = useState<Record<TransactionScope, number>>();
  const scope = scopes.find((s) => s.id === params.get("scope"))?.id || "all";
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [page, setPage] = useState(1);
  const columnCount = financials ? 10 : register ? 7 : 5;

  useEffect(() => {
    if (location.state?.focusSearch) search.current?.focus();
  }, [location.key, location.state]);

  function changeParams(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setPage(1);
    setParams(next, { replace: true });
  }
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const filterStatus = params.get("status") || "";
  const [filterClient, setFilterClient] = useState("");
  const [filterYear, setFilterYear] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [yearCounts, setYearCounts] = useState<TransactionYearCount[]>([]);
  const [yearCountsLoading, setYearCountsLoading] = useState(false);
  const [collapsedYears, setCollapsedYears] = useState<Set<string>>(() => new Set());
  const [suppliersByTransaction, setSuppliersByTransaction] = useState<Map<number, string[]>>(new Map());
  const deferredClientFilter = useDeferredValue(filterClient);
  const deferredStatusFilter = useDeferredValue(filterStatus);
  const requestSequence = useRef(0);
  const navigate = useNavigate();
  const pageSize = mode === "all" ? 50 : 12;

  useEffect(() => {
    let cancelled = false;
    void fetchClients()
      .then((response) => {
        if (!cancelled) setClients(new Map(response.items.map((client) => [client.id, client.name])));
      })
      .catch(() => {
        if (!cancelled) setClients(new Map());
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (mode !== "all") return;
    let cancelled = false;
    setYearCountsLoading(true);
    void fetchTransactionYears()
      .then((response) => {
        if (!cancelled) setYearCounts(response.items);
      })
      .catch(() => {
        if (!cancelled) setYearCounts([]);
      })
      .finally(() => {
        if (!cancelled) setYearCountsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => {
    setPage(1);
  }, [mode, clientId, scope]);

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError(null);
    try {
      const transactionResponse = await fetchTransactions({
        page: mode === "all" ? page : 1,
        size: pageSize,
        q: register ? deferredQuery : undefined,
        scope: register ? scope : "all",
        client_id: clientId,
        client: mode === "all" ? deferredClientFilter : "",
        status: mode === "all" ? deferredStatusFilter : "",
        year:
          mode === "all" && filterYear
            ? filterYear === UNDATED_YEAR_KEY
              ? "undated"
              : Number(filterYear)
            : undefined,
        sort: mode === "all" ? sortKey : "date",
        direction: mode === "all" ? sortDirection : "desc",
      });
      if (sequence !== requestSequence.current) return;

      setCounts(transactionResponse.counts);
      setRows(transactionResponse.items);
      setTotal(transactionResponse.total);
      const lastPage = Math.max(1, Math.ceil(transactionResponse.total / pageSize));
      if (mode === "all" && page > lastPage) {
        setPage(lastPage);
        return;
      }

      const supplierMap = new Map(
        transactionResponse.items.map((transaction) => [transaction.id, [] as string[]])
      );
      try {
        const supplierResponse = await getBulkTransactionSuppliers(
          transactionResponse.items.map((transaction) => transaction.id)
        );
        supplierResponse.items.forEach((item) => {
          supplierMap.set(
            item.transaction_id,
            item.suppliers.map((supplier) => supplier.name)
          );
        });
      } catch {
        // Supplier context is optional; core transaction data should remain usable.
      }
      if (sequence === requestSequence.current) setSuppliersByTransaction(supplierMap);
    } catch (loadError) {
      if (sequence === requestSequence.current) {
        setError(loadError instanceof Error ? loadError.message : "Failed to load transactions");
      }
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, [
    clientId,
    deferredQuery,
    register,
    scope,
    deferredClientFilter,
    deferredStatusFilter,
    filterYear,
    mode,
    page,
    pageSize,
    sortDirection,
    sortKey,
  ]);

  useEffect(() => {
    void load();
    return () => {
      requestSequence.current += 1;
    };
  }, [load]);

  const handleStatusChange = async (data: { newStatus: string; reason: string }) => {
    if (!selectedTransaction) return;
    try {
      await updateTransaction(selectedTransaction.id, {
        status: data.newStatus,
        status_reason: data.reason,
      });
      setIsStatusModalOpen(false);
      setSelectedTransaction(null);
      await load();
      onTransactionChanged?.();
      toast.success("Transaction status updated");
    } catch (updateError) {
      toast.error(updateError instanceof Error ? updateError.message : "Failed to update transaction status");
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const firstVisible = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastVisible = Math.min(page * pageSize, total);
  const groupedRows = mode === "all" && sortKey === "date" ? groupTransactionsByYear(rows) : null;
  const transactionReturnTo = location.pathname + location.search;
  const detailState = { transactionReturnTo };
  const allYearCount = yearCounts.reduce((sum, item) => sum + item.count, 0);
  const directionLabels =
    sortKey === "date"
      ? { desc: "Newest first", asc: "Oldest first" }
      : sortKey === "amount"
      ? { desc: "Highest first", asc: "Lowest first" }
      : { desc: "Z to A", asc: "A to Z" };

  function sortColumn(id: SortKey, label: string) {
    const selected = id === sortKey;
    const Icon = !selected ? ArrowUpDown : sortDirection === "desc" ? ArrowDown : ArrowUp;
    return (
      <TableHead aria-sort={!selected ? "none" : sortDirection === "desc" ? "descending" : "ascending"}>
        <button
          type="button"
          onClick={() => {
            setSortDirection(selected && sortDirection === "desc" ? "asc" : "desc");
            setSortKey(id);
            setCollapsedYears(new Set());
            setPage(1);
          }}
        >
          {label}
          <Icon size={14} aria-hidden />
        </button>
      </TableHead>
    );
  }

  const toggleYear = (yearKey: string) => {
    setCollapsedYears((current) => {
      const next = new Set(current);
      if (next.has(yearKey)) next.delete(yearKey);
      else next.add(yearKey);
      return next;
    });
  };

  const renderTransactionRow = (transaction: TransactionOut) => {
    const clientName = clients.get(transaction.client_id) || `Client #${transaction.client_id}`;
    const clientPO = transaction.client_po_amount ?? transaction.client_quote_amount ?? null;
    const supplierPO = transaction.supplier_po_amount ?? null;
    // Supplier orders are always in USD. No exchange rate is stored.
    const usd = (transaction.client_quote_currency?.trim().toUpperCase() || "USD") === "USD";
    const margin = usd && clientPO != null && supplierPO != null ? clientPO - supplierPO : null;
    const marginPercentage = clientPO && margin != null ? (margin / clientPO) * 100 : null;
    const supplierNames = suppliersByTransaction.get(transaction.id) || [];

    const money = (amount: number) => formatMoney(amount, transaction.client_quote_currency);
    const url = "/transactions/" + transaction.id;
    const description = (
      <TableCell className="ledger-description">
        <Link to={url} state={detailState}>
          <strong>{transaction.item_description || "Untitled transaction"}</strong>
          <small>
            {transaction.rfq_number || "#" + transaction.id}
            {!register && " · " + formatRfqDate(transaction.date_received)}
          </small>
        </Link>
      </TableCell>
    );
    const client = (
      <TableCell className="ledger-client">
        <Link to={url} state={detailState}>
          <CompanyMark name={clientName} />
          <span>{clientName}</span>
        </Link>
      </TableCell>
    );

    return (
      <TableRow
        key={transaction.id}
        className="group ledger-record"
        onClick={(event) => {
          if (
            (event.target as HTMLElement).closest("a,button,[role=menuitem],[data-slot=badge]") ||
            window.getSelection()?.toString()
          )
            return;
          navigate(url, { state: detailState });
        }}
      >
        {(register || financials) && (
          <TableCell className="ledger-date">{formatRfqDate(transaction.date_received)}</TableCell>
        )}
        {register ? client : description}
        {register ? description : client}
        <TableCell className="ledger-status" data-status={getCanonicalWorkflowStatus(transaction.status)}>
          {getStatusBadge(transaction.status || "")}
        </TableCell>
        <TableCell className="ledger-value">{clientPO != null ? money(clientPO) : "—"}</TableCell>
        {financials && (
          <>
            <TableCell>{supplierPO != null ? formatMoney(supplierPO) : "—"}</TableCell>
            <TableCell title={!usd ? "Spread requires matching currencies" : undefined}>
              {margin == null ? "—" : money(margin)}
            </TableCell>
            <TableCell>{formatPercent(marginPercentage)}</TableCell>
          </>
        )}
        {(register || financials) && (
          <TableCell className="ledger-suppliers">
            <SuppliersBadges suppliers={supplierNames} />
          </TableCell>
        )}
        <TableCell className="ledger-actions sticky right-0 z-[1] w-12 bg-card group-hover:bg-secondary">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for transaction ${transaction.id}`}>
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => navigate(`/transactions/${transaction.id}`, { state: detailState })}
              >
                <Eye aria-hidden="true" />
                View details
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setSelectedTransaction(transaction);
                  setIsStatusModalOpen(true);
                }}
              >
                <Edit aria-hidden="true" />
                Change status
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </TableCell>
      </TableRow>
    );
  };

  const table = (
    <section
      className={"hub-panel ledger " + (register ? "register" : "recent")}
      aria-labelledby="transactions-table-title"
      data-financials={financials}
    >
      {register && (
        <div className="ledger-filters">
          <div className="ledger-search">
            <Search size={18} aria-hidden />
            <Input
              ref={search}
              type="search"
              aria-label="Search transactions or RFQs"
              placeholder="Search transactions or RFQs"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>
          {clientId ? (
            <Button variant="secondary" onClick={() => changeParams({ client_id: "" })}>
              {clients.get(clientId) || "Client #" + clientId} ×
            </Button>
          ) : (
            <div>
              <Label htmlFor="transaction-client-filter" className="sr-only">
                Filter by client
              </Label>
              <Input
                id="transaction-client-filter"
                type="search"
                list="client-names"
                placeholder="All clients"
                value={filterClient}
                onChange={(e) => {
                  setFilterClient(e.target.value);
                  setPage(1);
                }}
              />
              <datalist id="client-names">
                {Array.from(clients, ([id, name]) => (
                  <option key={id} value={name} />
                ))}
              </datalist>
            </div>
          )}
          <div>
            <Label htmlFor="transaction-status-filter" className="sr-only">
              Filter by status
            </Label>
            <Input
              id="transaction-status-filter"
              type="search"
              list="status-names"
              placeholder="All statuses"
              value={filterStatus}
              onChange={(e) => changeParams({ status: e.target.value })}
            />
            <datalist id="status-names">
              {MANUAL_WORKFLOW_STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </datalist>
          </div>
          <div>
            <Label htmlFor="transaction-year-filter" className="sr-only">
              Filter by RFQ year
            </Label>
            <select
              id="transaction-year-filter"
              className="h-10 w-full rounded-md border border-input bg-input-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-[var(--color-ring-soft)]"
              value={filterYear}
              disabled={yearCountsLoading}
              onChange={(event) => {
                setFilterYear(event.target.value);
                setCollapsedYears(new Set());
                setPage(1);
              }}
            >
              <option value="">All RFQ years{allYearCount ? ` (${allYearCount})` : ""}</option>
              {yearCounts.map((item) => (
                <option key={item.year ?? UNDATED_YEAR_KEY} value={item.year ?? UNDATED_YEAR_KEY}>
                  {item.year ?? "No RFQ date"} ({item.count})
                </option>
              ))}
            </select>
          </div>

          <Button
            variant={financials ? "secondary" : "outline"}
            aria-pressed={financials}
            onClick={() => setFinancials(!financials)}
          >
            <ListFilter aria-hidden /> Financials
          </Button>
        </div>
      )}
      <div className="ledger-title">
        <h2 id="transactions-table-title">
          {register ? (
            <>
              Transaction register <span>{total}</span>
            </>
          ) : (
            <>
              <History size={19} />
              Recent transactions
            </>
          )}
        </h2>
        {register ? (
          <div className="ledger-sort">
            <div>
              <Label htmlFor="transaction-sort" className="sr-only">
                Sort transactions
              </Label>
              <select
                id="transaction-sort"
                className="h-10 w-full rounded-md border border-input bg-input-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-[var(--color-ring-soft)]"
                value={sortKey}
                onChange={(event) => {
                  setSortKey(event.target.value as SortKey);
                  setCollapsedYears(new Set());
                  setPage(1);
                }}
              >
                <option value="date">RFQ date</option>
                <option value="amount">Client value</option>
                <option value="client">Client</option>
              </select>
            </div>
            <div>
              <Label htmlFor="transaction-direction" className="sr-only">
                Sort direction
              </Label>
              <select
                id="transaction-direction"
                className="h-10 w-full rounded-md border border-input bg-input-background px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-[var(--color-ring-soft)]"
                value={sortDirection}
                onChange={(event) => {
                  setSortDirection(event.target.value as SortDirection);
                  setPage(1);
                }}
              >
                <option value="desc">{directionLabels.desc}</option>
                <option value="asc">{directionLabels.asc}</option>
              </select>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              variant={financials ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={financials}
              onClick={() => setFinancials(!financials)}
            >
              <ListFilter aria-hidden /> Financials
            </Button>
            <Link to={clientId ? "/transactions?client_id=" + clientId : "/transactions"}>
              View all <ArrowUpRight size={16} />
            </Link>
          </div>
        )}
      </div>
      <Table>
        <TableCaption className="sr-only">
          {register ? "All IDC Energy transactions" : "The most recent IDC Energy transactions"}
        </TableCaption>
        <TableHeader>
          <TableRow>
            {register ? (
              <>
                {sortColumn("date", "RFQ date")}
                {sortColumn("client", "Client")}
                <TableHead>Description</TableHead>
              </>
            ) : (
              <>
                {financials && <TableHead>RFQ date</TableHead>}
                <TableHead>Transaction</TableHead>
                <TableHead>Client</TableHead>
              </>
            )}
            <TableHead>Status</TableHead>
            {register ? sortColumn("amount", "Client value") : <TableHead>Client value</TableHead>}
            {financials && (
              <>
                <TableHead>Supplier PO</TableHead>
                <TableHead>Value spread</TableHead>
                <TableHead>Spread %</TableHead>
              </>
            )}
            {(register || financials) && <TableHead>Suppliers</TableHead>}
            <TableHead className="sticky right-0 z-10 w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={columnCount} className="h-28 text-center text-muted-foreground">
                Loading transactions...
              </TableCell>
            </TableRow>
          )}
          {error && !loading && (
            <TableRow>
              <TableCell colSpan={columnCount} className="h-28 text-center text-destructive">
                {error}
              </TableCell>
            </TableRow>
          )}
          {!loading && !error && rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={columnCount} className="h-28 text-center text-muted-foreground">
                {deferredQuery ||
                clientId ||
                scope !== "all" ||
                deferredClientFilter ||
                deferredStatusFilter ||
                filterYear
                  ? "No transactions match these filters."
                  : "No transactions yet."}
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            !error &&
            groupedRows?.map((group) => {
              const isCollapsed = collapsedYears.has(group.key);
              const label = group.key === UNDATED_YEAR_KEY ? "No RFQ date" : group.key;
              return (
                <Fragment key={group.key}>
                  <TableRow className="ledger-year">
                    <TableCell colSpan={columnCount} className="p-0">
                      <button
                        type="button"
                        className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left outline-none transition-[background-color,box-shadow,transform] duration-150 [transition-timing-function:var(--ease-out-ui)] active:scale-[0.995] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-ring-soft)] motion-reduce:transition-none motion-reduce:active:scale-100"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleYear(group.key)}
                      >
                        <ChevronDown
                          aria-hidden="true"
                          className={`size-4 shrink-0 text-primary transition-transform duration-150 [transition-timing-function:var(--ease-out-ui)] motion-reduce:transition-none ${
                            isCollapsed ? "-rotate-90" : ""
                          }`}
                        />
                        <span className="font-semibold text-foreground" data-numeric="true">
                          {label}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {group.items.length} {group.items.length === 1 ? "transaction" : "transactions"}{" "}
                          shown
                        </span>
                      </button>
                    </TableCell>
                  </TableRow>
                  {!isCollapsed && group.items.map(renderTransactionRow)}
                </Fragment>
              );
            })}
          {!loading && !error && groupedRows === null && rows.map(renderTransactionRow)}
        </TableBody>
      </Table>

      {mode === "all" && !error && (
        <footer className="flex flex-col gap-3 border-t border-border px-4 py-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p aria-live="polite">
            Showing {firstVisible}-{lastVisible} of {total} transactions
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={loading || page <= 1}
            >
              <ChevronLeft aria-hidden="true" />
              Previous
            </Button>
            <span className="min-w-20 text-center" data-numeric="true">
              Page {page} of {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              disabled={loading || page >= totalPages}
            >
              Next
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </footer>
      )}

      <ManualStatusChangeModal
        isOpen={isStatusModalOpen}
        onClose={() => {
          setIsStatusModalOpen(false);
          setSelectedTransaction(null);
        }}
        onSubmit={handleStatusChange}
        currentStatus={selectedTransaction?.status || undefined}
      />
    </section>
  );

  if (!register) return table;
  return (
    <>
      <div className="hub-tabs" role="group" aria-label="Transaction scope">
        {scopes.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-label={label + " " + (counts?.[id] ?? "")}
            aria-pressed={scope === id}
            onClick={() => {
              setCollapsedYears(new Set());
              changeParams({ scope: id === "all" ? "" : id });
            }}
          >
            <b className="font-medium">
              {id === "all" ? (
                <>
                  All<i className="not-italic hidden sm:inline"> transactions</i>
                </>
              ) : (
                label
              )}
            </b>
            <span className="hub-tab-count">{counts?.[id] ?? "–"}</span>
          </button>
        ))}
      </div>
      <HubSurface>{table}</HubSurface>
    </>
  );
}
