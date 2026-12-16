import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { formatCalendarDate, formatEasternDateTime } from "../lib/dateTime";
import { formatMoney } from "../lib/money";
import { getWorkflowStatusBadgeClass, getWorkflowStatusLabel } from "../lib/workflowStatus";
import type { SupplierOverviewQuote } from "../lib/api";
import type { CompanyData } from "./companyData";
import { CompanyFilters } from "./CompanyUI";
import { Badge } from "./ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

function Quotations({ quotes }: { quotes: SupplierOverviewQuote[] }) {
  if (!quotes.length) return <small>No quotation recorded</small>;
  return (
    <ul className="company-quotes">
      {quotes.map((quote) => (
        <li key={quote.id}>
          <strong>{formatMoney(quote.amount, quote.currency)}</strong>
          <small>
            {formatEasternDateTime(quote.created_at)}
            {quote.lead_time_days != null ? ` · ${quote.lead_time_days} day lead time` : ""}
          </small>
          {quote.notes && <p className="whitespace-pre-wrap text-sm">{quote.notes}</p>}
        </li>
      ))}
    </ul>
  );
}

// Keep these activity buckets aligned with the rollups from the API.
function activityFor(status?: string | null) {
  switch (status?.toLowerCase()) {
    case "loans-cleared":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    default:
      return "Active";
  }
}

export function CompanyHistory({ data }: { data: CompanyData }) {
  const [{ query, activity }, update] = useState({ query: "", activity: "" });
  const { pathname } = useLocation();
  const client = "client" in data;
  const name = client ? data.client.name : data.supplier.name;
  const title = client ? "Transaction history" : "Products and quotations";
  const labels = client
    ? ["Transaction and RFQ", "RFQ date", "Client PO", "Status", "Recorded value", "Invoice date"]
    : ["Product or request", "Client and RFQ", "RFQ date", "Status", "Quotations"];
  const rows = data.items.filter((item) => {
    if (activity && activityFor(item.status) !== activity) return false;
    return [
      item.item_description,
      item.rfq_number,
      "client_id" in item ? item.client_name : item.client_po_number,
      getWorkflowStatusLabel(item.status),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase().trim());
  });
  const state = { transactionReturnTo: pathname, transactionBackLabel: name };
  return (
    <section className="hub-panel company-history" aria-label={title}>
      <CompanyFilters
        query={query}
        activity={activity}
        update={update}
        count={rows.length}
        heading={title}
        searchLabel={client ? "Search transactions" : "Search products or RFQs"}
        options={["Active", "Completed", "Cancelled"]}
      />
      {!rows.length ? (
        <div className="py-10 text-center text-sm text-muted-foreground">
          {data.items.length ? (
            "No matching records."
          ) : (
            <>
              <strong className="block text-foreground">
                {client ? "No transaction history yet" : "No sourcing activity yet"}
              </strong>
              {client
                ? "Create a transaction for this client to start its account history."
                : "Link a supplier from a transaction to record products and quotes."}
            </>
          )}
        </div>
      ) : (
        <Table className="company-table company-orders">
          <caption className="sr-only">
            {title} for {name}
          </caption>
          <TableHeader>
            <TableRow>
              {labels.map((label) => (
                <TableHead scope="col" key={label}>
                  {label}
                </TableHead>
              ))}
              <TableHead scope="col">
                <span className="sr-only">Open transaction</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((item) => {
              const path = `/transactions/${item.transaction_id}`;
              const rfq = item.rfq_number || "RFQ number not recorded";
              const date = item.date_received ? (
                <time dateTime={item.date_received}>{formatCalendarDate(item.date_received)}</time>
              ) : (
                formatCalendarDate()
              );
              return (
                <TableRow key={item.transaction_id}>
                  <TableCell>
                    <Link to={path} state={state}>
                      <strong>{item.item_description || "Description not recorded"}</strong>
                    </Link>
                    {client && <small>{rfq}</small>}
                  </TableCell>
                  {"client_id" in item ? (
                    <>
                      <TableCell data-label="Client and RFQ">
                        <Link to={`/clients/${item.client_id}`}>{item.client_name}</Link>
                        <small>{rfq}</small>
                      </TableCell>
                      <TableCell data-label="RFQ date">{date}</TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell data-label="RFQ date">{date}</TableCell>
                      <TableCell data-label="Client PO">{item.client_po_number || "Not recorded"}</TableCell>
                    </>
                  )}
                  <TableCell data-label="Status">
                    <Badge variant="outline" className={getWorkflowStatusBadgeClass(item.status)}>
                      {getWorkflowStatusLabel(item.status)}
                    </Badge>
                  </TableCell>
                  {"quotes" in item ? (
                    <TableCell data-label="Quotations">
                      <Quotations quotes={item.quotes} />
                    </TableCell>
                  ) : (
                    <>
                      <TableCell data-label="Recorded value">
                        {item.amount == null ? (
                          "Not recorded"
                        ) : (
                          <>
                            <strong>{formatMoney(item.amount, item.currency)}</strong>
                            <small>{item.amount_source === "client-po" ? "Client PO" : "Proposal"}</small>
                          </>
                        )}
                      </TableCell>
                      <TableCell data-label="Invoice date">
                        {item.invoiced_at ? (
                          <time dateTime={item.invoiced_at}>{formatCalendarDate(item.invoiced_at)}</time>
                        ) : (
                          "Not recorded"
                        )}
                      </TableCell>
                    </>
                  )}
                  <TableCell>
                    <Link
                      to={path}
                      state={state}
                      aria-label={`Open transaction for ${item.item_description || name}`}
                      className="company-open"
                    >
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
  );
}
