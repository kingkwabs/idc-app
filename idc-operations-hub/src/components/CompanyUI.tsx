import { ChevronDown, Globe, Mail, MapPin, Phone, Search, StickyNote } from "lucide-react";
import type { ReactNode } from "react";
import type { ClientOut, SupplierOut } from "../lib/api";
import { formatMoney } from "../lib/money";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";
import "../styles/companies.css";

export function CompanyMark({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  return (
    <span className="company-mark" aria-hidden="true">
      {initials}
    </span>
  );
}

export function CurrencyValues({ totals }: { totals: { currency: string; amount: number }[] }) {
  return totals.length ? (
    <ul data-numeric="true">
      {totals.map((total) => (
        <li key={total.currency}>{formatMoney(total.amount, total.currency)}</li>
      ))}
    </ul>
  ) : (
    <span className="text-muted-foreground">Not recorded</span>
  );
}

interface FilterProps {
  query: string;
  activity: string;
  update: (next: { query: string; activity: string }) => void;
  count: number;
  heading: string;
  searchLabel: string;
  options: string[];
}

export function CompanyFilters({
  query,
  activity,
  update,
  count,
  heading,
  searchLabel,
  options,
}: FilterProps) {
  return (
    <div className="company-filters">
      <h2>
        {heading}
        <span aria-live="polite">{count}</span>
      </h2>
      <label>
        <Search aria-hidden="true" />
        <input
          type="search"
          autoComplete="off"
          placeholder={searchLabel}
          aria-label={searchLabel}
          value={query}
          onChange={(e) => update({ query: e.target.value, activity })}
        />
      </label>
      <label>
        <select
          aria-label="Activity"
          value={activity}
          onChange={(e) => update({ activity: e.target.value, query })}
        >
          <option value="">All activity</option>
          {options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" />
      </label>
    </div>
  );
}

function safeWebsite(value?: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function ContactDetails({
  company,
  preview = false,
}: {
  company: ClientOut | SupplierOut;
  preview?: boolean;
}) {
  const website = "website" in company && safeWebsite(company.website);
  return (
    <dl className="company-contact">
      <div>
        <dt>
          <Mail aria-hidden="true" />
          <span className="sr-only">Email</span>
        </dt>
        <dd>
          {company.email ? <a href={`mailto:${company.email}`}>{company.email}</a> : "No email recorded"}
        </dd>
      </div>
      <div>
        <dt>
          <Phone aria-hidden="true" />
          <span className="sr-only">Phone</span>
        </dt>
        <dd>{company.phone ? <a href={`tel:${company.phone}`}>{company.phone}</a> : "No phone recorded"}</dd>
      </div>
      <div>
        <dt>
          <MapPin aria-hidden="true" />
          <span className="sr-only">Address</span>
        </dt>
        <dd className={preview ? "line-clamp-2" : "whitespace-pre-wrap"}>
          {company.address || "No address recorded"}
        </dd>
      </div>
      {!preview && "website" in company && (
        <div>
          <dt>
            <Globe aria-hidden="true" />
            <span className="sr-only">Website</span>
          </dt>
          <dd>
            {website ? (
              <a target="_blank" rel="noreferrer" href={website}>
                Visit website
              </a>
            ) : (
              "No website recorded"
            )}
          </dd>
        </div>
      )}
    </dl>
  );
}

export function CompanyContactCard({
  company,
  kind,
  children,
}: {
  company: ClientOut | SupplierOut;
  kind: string;
  children?: ReactNode;
}) {
  return (
    <aside className="hub-panel company-contact-card" aria-label={kind + " profile"}>
      <div className="company-identity">
        <CompanyMark name={company.name} />
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Primary contact</p>
          <h2>{company.contact_name || "Not recorded"}</h2>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <button className="company-open" aria-label="View internal notes" title="Internal notes">
              <StickyNote size={18} aria-hidden="true" />
            </button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Internal notes</DialogTitle>
              <DialogDescription className="[overflow-wrap:anywhere]">{company.name}</DialogDescription>
            </DialogHeader>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {company.notes || "No internal notes have been recorded."}
            </p>
          </DialogContent>
        </Dialog>
      </div>
      <ContactDetails company={company} />
      {children}
    </aside>
  );
}
