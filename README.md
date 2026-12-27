# PDF-UA X-Ray

100% client-side PDF accessibility preflight inspector for **European Accessibility Act (EAA)**, **PDF/UA-1 (ISO 14289-1)**, and **WCAG 2.2 AA** compliance — zero backend, zero file uploads, zero telemetry.

## Features

- **Local PDF Structure & Audit Engine (`src/core/auditor.ts`)**
  - Inspects `/StructTreeRoot`, `/MarkInfo`, `/Lang`, `/ViewerPreferences` (`DisplayDocTitle`), and uncompressed XMP `/Metadata` (`pdfuaid:part`, `dc:title`).
  - Deterministic checks with exact `[Rule ID] — What failed. Expected: X. Fix: Y.` messages:
    - `PDFUA-TAG-001` — Tagged PDF structure (`/MarkInfo /Marked true` + `/StructTreeRoot`)
    - `PDFUA-LANG-001` — Document `/Lang` (BCP-47)
    - `PDFUA-TITLE-001` — Document title and `/ViewerPreferences /DisplayDocTitle`
    - `PDFUA-XMP-001` — XMP `pdfuaid:part = 1` identifier
    - `PDFUA-HEAD-001` — Logical heading hierarchy (`H1` start & skip detection, e.g. `H1 -> H3`)
    - `PDFUA-ALT-001` — Missing `/Alt` text on `/Figure` elements (decorative `/Artifact` exempt)
    - `PDFUA-TBL-001` / `PDFUA-TBL-002` — Table structure (`/Table`, `/TR`, `/TH` headers)
    - `WCAG-CONT-001` — Client-side canvas pixel contrast sampling (4.5:1 normal / 3.0:1 large text)
  - Downloadable **JSON** and standalone **HTML** audit reports (`src/core/reports.ts`).
- **1-Click Metadata & Alt-Text Quick-Fix (`src/core/fixer.ts`)**
  - Edit missing document title, `DisplayDocTitle`, `/Lang`, XMP `pdfuaid:part = 1`, and `/Figure` `/Alt` strings locally using `pdf-lib`, re-audit in place, and download the patched PDF.
- **2 Built-in DEMO Sample PDFs (`src/core/samples.ts`)**
  - `DEMO-compliant-eu-accessibility-brief.pdf` — compliant tagged PDF/UA-1 sample.
  - `DEMO-broken-corporate-invoice.pdf` — intentionally broken invoice missing `/Lang`, title/`DisplayDocTitle`, XMP `pdfuaid:part`, `/Alt`, `/TH` headers, skipped `H1 -> H3` heading, and low-contrast footer text.
- **Print Preflight Workbench UI (`src/App.tsx`, `src/ui/*`)**
  - Opens directly into the 3-pane inspector on `/` with bundled `IBM Plex Sans` + `IBM Plex Mono` fonts and `EN / DE / FR / ES` UI localization.
  - Left: Interactive PDF Structure Tag Tree.
  - Center: `pdfjs-dist` Canvas with numbered Reading Order overlays and red fail highlights.
  - Right: Audit Issues, Live Screen-Reader Simulator (NVDA/VoiceOver preview), and Quick-Fix editor.

## Development

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run Vitest unit tests (finite)
npm run build    # Type-check and build production bundle
```

## Privacy

All parsing, rendering, contrast sampling, patching, and report generation execute exclusively in browser memory using `pdf-lib` and `pdfjs-dist` (local bundled worker). Fonts are bundled locally via `@fontsource`. No external requests are made.
