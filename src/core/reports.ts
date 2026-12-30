import type { AuditReport, TagNode } from "./types";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderTagTreeText(nodes: TagNode[], depth = 0): string {
  const lines: string[] = [];
  for (const node of nodes) {
    const indent = "  ".repeat(depth);
    const order = node.readingOrder !== null ? `#${node.readingOrder} ` : "";
    const meta = node.alt
      ? ` [Alt: "${node.alt}"]`
      : node.textPreview
        ? ` — ${node.textPreview.slice(0, 64)}`
        : "";
    lines.push(`${indent}${order}<${node.type}> (p.${node.page})${meta}`);
    if (node.children.length > 0) {
      lines.push(renderTagTreeText(node.children, depth + 1));
    }
  }
  return lines.join("\n");
}

export function formatReportJson(report: AuditReport): string {
  return JSON.stringify(report, null, 2);
}

export function formatReportHtml(report: AuditReport): string {
  const { metadata, summary, issues, screenReaderFlow, tagTree } = report;

  const issueRows = issues
    .map((issue) => {
      const badgeClass =
        issue.severity === "fail"
          ? "badge-fail"
          : issue.severity === "warn"
            ? "badge-warn"
            : "badge-pass";
      return `
        <tr>
          <td><span class="badge ${badgeClass}">${escapeHtml(issue.severity.toUpperCase())}</span></td>
          <td class="mono">${escapeHtml(issue.ruleId)}<div class="sub">${escapeHtml(issue.standard)} · ${escapeHtml(issue.clause)}</div></td>
          <td class="mono">${issue.page ?? "Doc"}</td>
          <td>${escapeHtml(issue.message)}</td>
        </tr>`;
    })
    .join("");

  const srRows = screenReaderFlow
    .map(
      (item) => `
      <li>
        <span class="mono idx">${String(item.index).padStart(2, "0")}</span>
        <span class="role">${escapeHtml(item.role)}</span>
        <span>${escapeHtml(item.text)}</span>
      </li>`,
    )
    .join("");

  const treeText =
    tagTree.length > 0
      ? escapeHtml(renderTagTreeText(tagTree))
      : "No /StructTreeRoot found in document.";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>PDF-UA X-Ray Audit Report — ${escapeHtml(metadata.fileName)}</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px;
      background: #F1F5F9;
      color: #0F172A;
      font-family: "IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      line-height: 1.5;
    }
    .sheet {
      max-width: 1040px;
      margin: 0 auto;
      background: #FFFFFF;
      border: 1px solid #CBD5E1;
      border-radius: 6px;
      padding: 28px 32px;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 1px solid #CBD5E1;
      padding-bottom: 16px;
      margin-bottom: 20px;
    }
    h1 { margin: 0 0 4px 0; font-size: 20px; letter-spacing: -0.01em; }
    h2 { margin: 24px 0 10px 0; font-size: 14px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; }
    .mono { font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
    .sub { color: #64748B; font-size: 11px; margin-top: 2px; }
    .status {
      padding: 5px 10px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 600;
      border: 1px solid;
    }
    .status-ok { background: #ECFDF5; border-color: #10B981; color: #065F46; }
    .status-fail { background: #FEF2F2; border-color: #EF4444; color: #991B1B; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 18px;
    }
    .kpi {
      border: 1px solid #CBD5E1;
      border-radius: 4px;
      padding: 10px 12px;
      background: #F8FAFC;
    }
    .kpi .label { font-size: 11px; color: #64748B; text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi .val { font-size: 20px; font-weight: 600; margin-top: 2px; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px 16px;
      border: 1px solid #E2E8F0;
      border-radius: 4px;
      padding: 12px;
      background: #FFFFFF;
      font-size: 12px;
    }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td {
      border: 1px solid #E2E8F0;
      padding: 8px 10px;
      text-align: left;
      vertical-align: top;
      font-size: 12px;
    }
    th { background: #F8FAFC; color: #334155; font-weight: 600; }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 700;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      border: 1px solid;
    }
    .badge-fail { background: #FEF2F2; color: #991B1B; border-color: #FCA5A5; }
    .badge-warn { background: #FFFBEB; color: #92400E; border-color: #FCD34D; }
    .badge-pass { background: #ECFDF5; color: #065F46; border-color: #6EE7B7; }
    pre {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 4px;
      padding: 12px;
      font-size: 11px;
      overflow-x: auto;
      line-height: 1.5;
    }
    ol.sr-list { list-style: none; padding: 0; margin: 0; border: 1px solid #E2E8F0; border-radius: 4px; }
    ol.sr-list li {
      display: flex;
      gap: 10px;
      padding: 7px 10px;
      border-bottom: 1px solid #F1F5F9;
      font-size: 12px;
    }
    ol.sr-list li:last-child { border-bottom: 0; }
    .idx { color: #64748B; min-width: 24px; }
    .role {
      color: #0F766E;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11px;
      min-width: 110px;
    }
    footer {
      margin-top: 24px;
      padding-top: 12px;
      border-top: 1px solid #E2E8F0;
      font-size: 11px;
      color: #64748B;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <header>
      <div>
        <h1>PDF-UA X-Ray — Accessibility Preflight Report</h1>
        <div class="sub mono">${escapeHtml(metadata.fileName)} · ${metadata.pageCount} page(s) · Generated ${escapeHtml(report.generatedAt)}</div>
      </div>
      <div class="status ${summary.isCompliant ? "status-ok" : "status-fail"}">
        ${summary.isCompliant ? "PDF/UA-1 Preflight Ready" : "Action Required"}
      </div>
    </header>

    <div class="kpis">
      <div class="kpi"><div class="label">Score</div><div class="val mono">${summary.score}%</div></div>
      <div class="kpi"><div class="label">Fail</div><div class="val mono" style="color:#B91C1C">${summary.fail}</div></div>
      <div class="kpi"><div class="label">Warn</div><div class="val mono" style="color:#B45309">${summary.warn}</div></div>
      <div class="kpi"><div class="label">Pass</div><div class="val mono" style="color:#047857">${summary.pass}</div></div>
      <div class="kpi"><div class="label">Figures / No Alt</div><div class="val mono">${summary.figuresTotal} / ${summary.figuresMissingAlt}</div></div>
    </div>

    <h2>Document Metadata</h2>
    <div class="meta-grid mono">
      <div>Tagged (/MarkInfo): <strong>${metadata.markInfoMarked ? "true" : "false / missing"}</strong></div>
      <div>StructTreeRoot: <strong>${metadata.hasStructTreeRoot ? "present" : "missing"}</strong></div>
      <div>Language (/Lang): <strong>${escapeHtml(metadata.lang ?? "missing")}</strong></div>
      <div>Title (/Title): <strong>${escapeHtml(metadata.title ?? "missing")}</strong></div>
      <div>DisplayDocTitle: <strong>${metadata.displayDocTitle ? "true" : "false / missing"}</strong></div>
      <div>XMP pdfuaid:part: <strong>${escapeHtml(metadata.pdfuaidPart ?? "missing")}</strong></div>
      <div>Contrast Coverage: <strong>${
        summary.contrastCheckedPages !== undefined
          ? `${summary.contrastCheckedPages.length} / ${metadata.pageCount} page(s)${
              summary.contrastUncheckedPages && summary.contrastUncheckedPages.length > 0
                ? ` (unchecked: ${escapeHtml(summary.contrastUncheckedPages.join(", "))})`
                : ""
            }`
          : summary.contrastChecked
            ? "Checked"
            : `0 / ${metadata.pageCount} page(s) (unchecked)`
      }</strong></div>
    </div>

    <h2>Rule Evaluation (${issues.length})</h2>
    <table>
      <thead>
        <tr>
          <th style="width:72px">Status</th>
          <th style="width:170px">Rule</th>
          <th style="width:52px">Page</th>
          <th>Finding</th>
        </tr>
      </thead>
      <tbody>${issueRows}</tbody>
    </table>

    <h2>Simulated Screen-Reader Flow</h2>
    <ol class="sr-list">${srRows || "<li>No tagged reading order available.</li>"}</ol>

    <h2>Structure Tag Tree</h2>
    <pre class="mono">${treeText}</pre>

    <footer>
      <span>Generated locally in browser by PDF-UA X-Ray v${escapeHtml(report.engineVersion)}</span>
      <span>Standards: ISO 14289-1 (PDF/UA-1) · EAA · WCAG 2.2 AA</span>
    </footer>
  </div>
</body>
</html>`;
}
