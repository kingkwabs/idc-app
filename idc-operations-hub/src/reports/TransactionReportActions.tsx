import { useEffect, useId, useRef, useState } from "react";
import { Download, FileText, LoaderCircle, Printer } from "lucide-react";

import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "../components/ui/dialog";
import { fetchTransactionReport } from "../lib/api";
import { useTransactionSaving } from "../lib/transactionWrites";
import { describeReport, type ReportView } from "./transactionReport";
import "./transactionReport.css";

function ReportPreview({ report }: { report: ReportView }) {
  return (
    <article className="space-y-5 text-sm tabular-nums [overflow-wrap:anywhere]">
      <header className="border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-medium text-muted-foreground">
          <span className="font-semibold uppercase tracking-wider text-primary">IDC Energy · Internal use only</span>
          <span>{report.generated}</span>
        </div>
        <h3 className="mt-3 text-xl font-semibold">{report.title}</h3>
        <p className="mt-1 font-medium">{report.client}</p>
        <p className="mt-2 whitespace-pre-line">{report.description}</p>
        <div className="mt-3 flex flex-wrap justify-between gap-2">
          <span className="font-semibold text-primary">{report.status}</span>
          <span className="text-muted-foreground">{report.documents}</span>
        </div>
        <p className="mt-2"><span className="text-muted-foreground">Suppliers</span> {report.suppliers}</p>
      </header>
      {report.sections.map(({ title, fields, note }) => (
        <section key={title} className="break-inside-avoid">
          <h4 className="border-b pb-1.5 font-semibold">{title}</h4>
          <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2 print:grid-cols-2">
            {fields.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
        </section>
      ))}
      {report.tables.map(({ title, columns, rows }) => (
        <table key={title} className="w-full table-fixed text-left text-xs">
          <caption className="pb-2 text-left text-sm font-semibold">{title}</caption>
          <thead className="border-y bg-secondary text-muted-foreground">
            <tr>{columns.map((label) => (
              <th key={label} scope="col" className="p-1.5 font-medium first:w-[43%] last:text-right">{label}</th>
            ))}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="break-inside-avoid border-b align-top">
                {row.map((value, col) => <td key={columns[col]} className="p-1.5 last:text-right">{value}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </article>
  );
}

type ReportAction = "preview" | "download";

export function TransactionReportActions({ transactionId, disabled }: { transactionId: number; disabled?: boolean }) {
  const saving = useTransactionSaving(transactionId);
  const disclosureId = useId();
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<ReportView | null>(null);
  const [busy, setBusy] = useState<ReportAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function run(action: ReportAction, snapshot?: ReportView) {
    if (request.current || saving || disabled) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setError(null);
    setBusy(action);
    try {
      const view = snapshot ?? describeReport(await fetchTransactionReport(transactionId, signal));
      if (signal.aborted) return;
      if (action === "preview") {
        setReport(view);
      } else {
        const { downloadReportPdf } = await import("./transactionReportPdf");
        if (!signal.aborted) await downloadReportPdf(view, signal);
      }
    } catch {
      if (!signal.aborted) {
        setError(action === "preview" ? "Could not load the report. Try again." : "Could not create the PDF. Try downloading again.");
      }
    } finally {
      if (!signal.aborted) {
        setBusy(null);
        request.current = null;
      }
    }
  }

  function togglePreview(next: boolean) {
    setOpen(next);
    if (next) {
      void run("preview");
    } else {
      request.current?.abort();
      request.current = null;
      setBusy(null);
      setReport(null);
      setError(null);
    }
  }

  const downloadButton = (snapshot?: ReportView) => (
    <Button
      type="button"
      className="h-10"
      variant={snapshot ? "default" : "outline"}
      aria-describedby={snapshot ? undefined : disclosureId}
      disabled={disabled || saving || busy !== null}
      onClick={() => void run("download", snapshot)}
    >
      {busy === "download" ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Download aria-hidden />}
      {busy === "download" ? "Preparing PDF…" : "Download PDF"}
    </Button>
  );

  return (
    <div className="space-y-2">
      <p id={disclosureId} className="text-xs font-medium text-muted-foreground">
        {saving ? "Saving changes… Reports will be available when saving finishes." : "Internal report · Includes supplier costs"}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Dialog open={open} onOpenChange={togglePreview}>
          <DialogTrigger asChild>
            <Button type="button" variant="outline" className="h-10" aria-describedby={disclosureId} disabled={disabled || saving || busy !== null}>
              <FileText aria-hidden /> Preview report
            </Button>
          </DialogTrigger>
          <DialogContent data-management-report="" className="max-w-3xl grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:p-0 [&>button]:size-10">
            <header className="border-b py-4 pl-5 pr-14 print:hidden">
              <DialogTitle>Management report</DialogTitle>
              <DialogDescription className="mt-1">Includes saved financials and supplier costs. For internal use only.</DialogDescription>
            </header>
            <div className="min-h-0 overflow-y-auto p-5 sm:p-7 print:overflow-visible print:p-0" tabIndex={0} aria-label="Report preview" role="region">
              {busy === "preview" && <p role="status">Loading report…</p>}
              {report && <ReportPreview report={report} />}
            </div>
            <DialogFooter className="items-stretch border-t bg-card px-5 py-4 print:hidden">
              {error && <p role="alert" className="flex-1 self-center text-sm text-destructive">{error}</p>}
              {report ? (
                <>
                  <Button type="button" variant="outline" className="h-10" onClick={() => window.print()}><Printer aria-hidden /> Print</Button>
                  {downloadButton(report)}
                </>
              ) : error && <Button type="button" onClick={() => void run("preview")}>Try again</Button>}
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {downloadButton()}
      </div>
      {!open && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
