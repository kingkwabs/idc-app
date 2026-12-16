import regularFont from "@expo-google-fonts/ibm-plex-sans/400Regular/IBMPlexSans_400Regular.ttf?url";
import semiboldFont from "@expo-google-fonts/ibm-plex-sans/600SemiBold/IBMPlexSans_600SemiBold.ttf?url";
import { jsPDF } from "jspdf";
import { autoTable, type UserOptions } from "jspdf-autotable";
import type { ReportView } from "./transactionReport";

const family = "IBMPlexSans";

async function fontData(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Report font unavailable");
  const data = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let i = 0; i < data.length; i += 8192) {
    binary += String.fromCharCode(...data.subarray(i, i + 8192));
  }
  return btoa(binary);
}

// PDF uses sRGB. Let the browser resolve the same OKLCH tokens used by the preview.
function reportColors() {
  const styles = getComputedStyle(document.documentElement);
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Report colors unavailable");
  function color(token: string): [number, number, number] {
    context.fillStyle = styles.getPropertyValue(token).trim();
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b];
  }
  return {
    text: color("--foreground"), muted: color("--muted-foreground"), accent: color("--primary"),
    rule: color("--border"), shade: color("--secondary"),
  };
}

export async function downloadReportPdf(report: ReportView, signal: AbortSignal) {
  const [regular, semibold] = await Promise.all([fontData(regularFont, signal), fontData(semiboldFont, signal)]);
  if (signal.aborted) return;
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true, putOnlyUsedFonts: true });
  doc.setProperties({ title: report.title, author: "IDC Energy", subject: "Internal management report" });
  doc.addFileToVFS("Regular.ttf", regular);
  doc.addFileToVFS("Semibold.ttf", semibold);
  doc.addFont("Regular.ttf", family, "normal");
  doc.addFont("Semibold.ttf", family, "bold");
  const colors = reportColors();
  const { width, height } = doc.internal.pageSize;
  const margin = { left: 40, right: 40, top: 66, bottom: 58 };
  const right = width - margin.right;
  const contentWidth = right - margin.left;
  let y = margin.top;

  function block(options: UserOptions, spacing = 12) {
    autoTable(doc, {
      theme: "plain",
      startY: y,
      margin,
      rowPageBreak: "avoid",
      headStyles: { textColor: colors.text, fontSize: 12, cellPadding: { vertical: 5, horizontal: 0 } },
      styles: { font: family, fontSize: 10, textColor: colors.text, cellPadding: { vertical: 3, horizontal: 0 } },
      didDrawPage: ({ cursor }) => { y = cursor.y + spacing; },
      ...options,
    });
  }

  block({
    body: [
      [{ content: report.title, styles: { fontSize: 20, fontStyle: "bold" } }],
      [{ content: report.client, styles: { fontSize: 13, fontStyle: "bold" } }],
      [report.description],
      [{ content: report.status, styles: { fontSize: 11, textColor: colors.accent, fontStyle: "bold" } }],
      [`Suppliers    ${report.suppliers}`],
      [{ content: report.documents, styles: { textColor: colors.muted } }],
    ],
  });

  for (const section of report.sections) {
    block({
      head: [[{ content: section.title, colSpan: 2 }]],
      body: section.fields.map(([label, value]) => [label, value]),
      columnStyles: {
        0: { cellWidth: contentWidth * 0.34, textColor: colors.muted },
        1: { fontStyle: "bold" },
      },
      bodyStyles: { lineWidth: { top: 0.4 }, lineColor: colors.rule },
      foot: section.note ? [[{ content: section.note, colSpan: 2 }]] : [],
      footStyles: { fontStyle: "normal", fontSize: 9, textColor: colors.muted },
      showFoot: "lastPage",
      pageBreak: "avoid",
    });
  }

  for (const table of report.tables) {
    block({
      head: [
        [{ content: table.title, colSpan: table.columns.length }],
        table.columns.map((label, index) => ({
          content: label,
          styles: { fontSize: 9, fillColor: colors.shade, cellPadding: 5, halign: index === 2 ? "right" : "left" },
        })),
      ],
      body: table.rows,
      columnStyles: { 0: { cellWidth: contentWidth * 0.5 }, 2: { halign: "right" } },
      bodyStyles: { cellPadding: 5, lineWidth: { bottom: 0.4 }, lineColor: colors.rule },
    });
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...colors.rule).setLineWidth(0.6);
    doc.line(margin.left, 51, right, 51);
    doc.line(margin.left, height - 43, right, height - 43);
    doc.setFont(family, "bold").setFontSize(11).setTextColor(...colors.accent);
    doc.text("IDC ENERGY", margin.left, 37);
    doc.setFontSize(9).setTextColor(...colors.text).text("MANAGEMENT REPORT", margin.left + 76, 37);
    doc.setFont(family, "normal").setTextColor(...colors.muted);
    doc.text(report.generated, right, 37, { align: "right" });
    doc.text(`${report.title}    /    Internal use only`, margin.left, height - 26);
    doc.text(`${page} of ${pages}`, right, height - 26, { align: "right" });
  }
  await doc.save(report.filename, { returnPromise: true });
}
