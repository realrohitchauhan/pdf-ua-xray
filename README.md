# PDF-UA X-Ray

100% client-side PDF accessibility preflight inspector and metadata quick-fix workbench for **PDF/UA-1 (ISO 14289-1)**, **European Accessibility Act (EAA)**, and **WCAG 2.2 AA** compliance.

Zero backend. Zero file uploads. Zero analytics or telemetry. Zero external font or CDN requests.

---

## Key Capabilities

- **3-Pane Print-Preflight Workbench (`src/App.tsx`, `src/ui/*`)**
  - Opens directly on `/` into the workbench with no marketing landing chrome.
  - **Left (`TagTreePanel.tsx`)**: WAI-ARIA TreeView (`role="tree"` / `role="treeitem"`, roving `tabIndex`, `aria-expanded`, `aria-level`, `aria-posinset`, `aria-setsize`), ancestor auto-expansion, reading-order badges, `/Artifact` labels, and metadata + font/`/ToUnicode` status rows.
  - **Center (`PdfCanvasPanel.tsx`)**: Cached `PDFDocumentProxy` canvas rendering with deterministic page/task cleanup, numbered reading-order overlays, red fail highlights, zoom/page controls, and live WCAG 2.2 AA pixel contrast sampling.
  - **Right (`InspectorPanel.tsx`)**: Searchable/filterable **Audit Issues** with font embedding & `/ToUnicode` inspector card and edge-case banners (`PDFUA-PARSE-001`, `PDFUA-SEC-001`, `PDFUA-SCAN-001`), keyboard-accessible **Screen Reader** playback, and local **Quick-Fix** metadata & `/Alt` editor (auto-disabled when structurally unsupported).
  - **Bidirectional 3-Pane Sync (`src/ui/paneSync.ts`)**: Selecting a tag, canvas overlay, issue, screen-reader row, or Quick-Fix `/Figure` field syncs and auto-scrolls across all three panes.
  - UI localization in `EN`, `DE`, `FR`, and `ES` (`src/core/i18n.ts`), plus skip link and `aria-live` status/error announcements (`src/ui/announcements.ts`).
  - Keyboard shortcuts: `Ctrl+K` / `Cmd+K` focuses issue search; `Escape` clears active selection/drag/guard state; `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`, `Home`, `End`, `*`, `Enter`/`Space`, and type-ahead navigate the tag tree (`src/ui/treeNav.ts`).
- **Canonical Rule Diagnostics (`src/core/types.ts`)**
  - Every finding uses the exact message contract:
    ```text
    [Rule ID] — What failed. Expected: X. Fix: Y.
    ```
- **Local Quick-Fix (`src/core/fixer.ts`)**
  - Patches `/Title`, `/ViewerPreferences /DisplayDocTitle`, `/Lang`, uncompressed XMP `pdfuaid:part = 1`, and existing `/Figure /Alt` descriptions in browser memory via `pdf-lib` inside a Web Worker (`src/core/pdfWorker.ts`), re-audits immediately, and exports the patched PDF.
  - Explicitly refuses writes on malformed, encrypted, or scanned PDFs (`PDFUA-PARSE-001` / `PDFUA-SEC-001` / `PDFUA-SCAN-001`).
- **Offline Reports (`src/core/reports.ts`)**
  - Exports structured **JSON** and self-contained escaped **HTML** reports with zero external assets.
- **2 Built-in Synthetic Sample PDFs (`src/core/samples.ts`)**
  - `DEMO-broken-corporate-invoice.pdf` — loaded on first paint to demonstrate intentional PDF/UA-1 and WCAG contrast failures.
  - `DEMO-compliant-eu-accessibility-brief.pdf` — compliant tagged PDF/UA-1 reference brief with `/Tabs /S` and `/TH /Scope /Column`.

---

## Rule Catalog

| Rule ID | Standard / Clause | Category | Check |
| :--- | :--- | :--- | :--- |
| `PDFUA-PARSE-001` | ISO 32000-1 §7.5 | `structure` | Pre-audit check for empty files, missing `%PDF-` header, broken xref/catalog, or corrupt page trees (structured report, no crash). |
| `PDFUA-SEC-001` | ISO 14289-1 §7.16 | `security` | Detects `/Encrypt` dictionaries and restricted accessibility extraction bits (`P` bit 10); disables incompatible Quick-Fix writes. |
| `PDFUA-SCAN-001` | ISO 14289-1 §7.1 / §7.3 | `structure` | Detects image-only/scanned PDFs (raster `/Image` XObjects with zero extractable text operators) and provides OCR guidance. |
| `PDFUA-TAG-001` | ISO 14289-1 §7.1 | `structure` | Verifies `/MarkInfo << /Marked true >>` and presence of `/StructTreeRoot`. |
| `PDFUA-TAG-002` | ISO 14289-1 §7.1 | `structure` | Detects untagged/orphan text operators outside marked-content sequences (`BDC`/`EMC`) or `/Artifact` on MCID-tagged pages. |
| `PDFUA-LANG-001` | ISO 14289-1 §7.2 | `metadata` | Validates catalog `/Lang` presence and BCP-47 syntax (e.g., `en-US`, `de-DE`). Quick-Fixable. |
| `PDFUA-LANG-002` | ISO 14289-1 §7.2 | `metadata` | Validates element-level `/Lang` overrides on non-artifact structure nodes. |
| `PDFUA-TITLE-001` | ISO 14289-1 §7.1 | `metadata` | Requires non-empty `/Title` / XMP `dc:title` and `/ViewerPreferences << /DisplayDocTitle true >>`. Quick-Fixable. |
| `PDFUA-XMP-001` | ISO 14289-1 §5 / XMP | `metadata` | Requires XMP `/Metadata` stream declaring `pdfuaid:part = "1"`. Quick-Fixable. |
| `PDFUA-HEAD-001` | ISO 14289-1 §7.4.2 | `headings` | Checks `H1`–`H6` presence, `H1` start, and skipped heading levels (e.g., `H1 -> H3`). |
| `PDFUA-ALT-001` | ISO 14289-1 §7.3 | `alt-text` | Flags non-artifact `/Figure` elements missing non-empty `/Alt`; `/Artifact` subtrees are exempt. Quick-Fixable. |
| `PDFUA-TBL-001` | ISO 14289-1 §7.5 | `tables` | Verifies each non-artifact `/Table` contains `/TR` row elements. |
| `PDFUA-TBL-002` | ISO 14289-1 §7.5 | `tables` | Verifies each `/Table` declares `/TH` header cells. |
| `PDFUA-TBL-003` | ISO 14289-1 §7.5 | `tables` | Verifies `/TH` header cells declare valid `/Scope` (`/Column`, `/Row`, or `/Both`). |
| `PDFUA-LIST-001` | ISO 14289-1 §7.6 | `structure` | Validates `/L` -> `/LI` -> `/Lbl` / `/LBody` list hierarchy. |
| `PDFUA-TABS-001` | ISO 14289-1 §7.18.3 | `structure` | Verifies every page in a tagged PDF declares `/Tabs /S` (structure tab order). |
| `PDFUA-ORDER-001` | ISO 14289-1 §7.2 | `structure` | Warns on reading-order jumps where overlapping-column logical order contradicts visual top-to-bottom layout. |
| `PDFUA-FONT-001` | ISO 14289-1 §7.21.4 | `metadata` | Inspects page `/Resources /Font` dictionaries for embedded glyph streams (`/FontFile`, `/FontFile2`, `/FontFile3`, or `Type3` `/CharProcs`); warns on unembedded Standard 14 fonts. |
| `PDFUA-FONT-002` | ISO 14289-1 §7.21.7 | `metadata` | Checks `/ToUnicode` CMap or standard Unicode encoding coverage for extractable text. |
| `WCAG-CONT-001` | WCAG 2.2 SC 1.4.3 | `contrast` | Samples rendered canvas pixels around each text item (`>= 4.5:1` normal, `>= 3.0:1` large text `>= 18pt` or `>= 14pt` bold). Emits `low`-confidence advisories on high-variance raster/gradient backgrounds. |

---

## Architecture Overview

Pure PDF logic is kept free of React/JSX so it executes fast in Vitest (`environment: "node"`).

```text
src/
├── core/
│   ├── types.ts          # Shared report contracts & canonical formatRuleMessage()
│   ├── classifier.ts     # Pre-audit malformed / encrypted / scanned classifier
│   ├── diagnostics.ts    # Edge-case diagnostics, Quick-Fix gate & font status summary
│   ├── auditor.ts        # Structural tree, RoleMap, cycle-hardened PDF/UA rule engine
│   ├── mcid.ts           # Content-stream MCID/MCR bbox extraction & orphan text scan
│   ├── fonts.ts          # Font embedding & /ToUnicode CMap inspection
│   ├── contrast.ts       # WCAG 2.2 AA pixel-buffer sampler & variance advisory
│   ├── fixer.ts          # Client-side pdf-lib metadata & Figure /Alt patcher
│   ├── memory.ts         # 50/150 MB RAM assessment, buffer copy & PDF.js cleanup helpers
│   ├── workerProtocol.ts # Pure worker message contract & shared executor
│   ├── pdfWorker.ts      # Locally bundled Vite module Web Worker entrypoint
│   ├── pdfWorkerClient.ts# Lazy transferable Web Worker client with main-thread fallback
│   ├── reports.ts        # JSON & standalone escaped HTML report formatters
│   ├── samples.ts        # Built-in compliant & broken DEMO PDF builders
│   └── i18n.ts           # EN / DE / FR / ES UI strings
├── ui/
│   ├── TagTreePanel.tsx  # WAI-ARIA TreeView, ancestor auto-expand & font status rows
│   ├── PdfCanvasPanel.tsx# Cached PDF.js canvas render, overlays & contrast sampling
│   ├── InspectorPanel.tsx# Derived Quick-Fix state, Screen Reader & Font inspector
│   ├── EdgeCaseBanner.tsx# Malformed / encrypted / scanned & >150 MB RAM guard banners
│   ├── ErrorBoundary.tsx # Runtime fallback card with copyable diagnostics
│   ├── inspectorState.ts # Pure Quick-Fix draft & Screen Reader playback helpers
│   ├── paneSync.ts       # 3-pane selection sync, ancestor expansion & safe scroll
│   ├── treeNav.ts        # WAI-ARIA TreeView traversal & keyboard action reducer
│   └── announcements.ts  # Polite status & assertive error live-region formatters
├── components/ui/        # Radix + Tailwind primitives (button, badge, input, tabs)
└── App.tsx               # 3-pane workbench shell, RAM guard, live regions & exports
tests/
├── core/                 # Core engine, classifier, worker & adversarial PDF matrix tests
└── ui/                   # 3-pane state/sync & WAI-ARIA tree/a11y SSR unit tests
```

---

## Browser RAM Boundaries & Scope Notes

| File Size | Behavior |
| :--- | :--- |
| `<= 50 MB` | Standard in-browser inspection inside the bundled Web Worker (`src/core/pdfWorker.ts`) and active-page contrast sampling. |
| `> 50 MB` | Prominent warning banner (`LARGE_FILE_WARNING_BYTES = 50 * 1024 * 1024`) noting higher local RAM/time usage. |
| `> 150 MB` | Hard-guard confirmation banner (`HARD_GUARD_FILE_BYTES = 150 * 1024 * 1024`, `role="alertdialog"`) with estimated peak RAM before allocating bytes, plus deterministic PDF.js page/task cleanup and off-main-thread Web Worker execution. |

### Out of Scope for v1

- Server-side or cloud OCR, AI alt-text generation, or remote file storage.
- Rebuilding `/StructTreeRoot` for untagged PDFs or rewriting page content-stream `BDC`/`EMC` markers.
- Full Matterhorn Protocol parity (e.g., XFA forms, JavaScript actions, 3D/rich-media annotations, digital signature validation, PDF/A conversion).
- PDF/UA-2 (ISO 14289-2) full namespace support (v1 targets PDF/UA-1).

---

## Local Usage & Verification

Requires **Node.js 22+** (or compatible LTS) and `npm`.

```bash
npm ci               # Install locked dependencies
npm run dev          # Start local Vite dev server
npm run typecheck    # Run tsc -b across src/, configs, and tests/
npm run lint         # Run ESLint 9 flat config
npm test             # Run Vitest unit tests (finite, non-watch)
npm run build        # Typecheck and produce static dist/ bundle
npm run verify       # Full CI gate: typecheck && lint && test && build
npm run preview      # Serve production dist/ bundle locally
```

CI (`.github/workflows/ci.yml`) runs `npm run verify` on every pull request and push to `main`.

---

## Zero-Backend & Privacy Guarantee

- All parsing (`pdf-lib`), rendering (`pdfjs-dist` with local worker imported via `?url`), contrast sampling, metadata patching, and JSON/HTML report generation run strictly inside browser memory.
- Fonts (`@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`) are bundled directly into `dist/assets/`.
- The app makes **zero** runtime `fetch`, `XMLHttpRequest`, `WebSocket`, or `navigator.sendBeacon` calls. The only external URL in `src/` is the passive [GitHub Issues](https://github.com/realrohitchauhan/pdf-ua-xray/issues) link in the footer (plus static XML namespace identifiers inside generated XMP metadata).
- You can verify offline behavior in DevTools -> **Network** (filter `Fetch/XHR`) or by inspecting `dist/` after `npm run build`.

---

## Project Documentation

- [`SPEC.md`](./SPEC.md) — Functional specification, zero-backend invariant, and RAM budget
- [`AGENTS.md`](./AGENTS.md) — Engineering conventions, UI craft rules, and multi-agent workflow
- [`BOARD.md`](./BOARD.md) — Delivery ticket board and PR status
- [`HANDOFF.md`](./HANDOFF.md) — Cross-account session log and verification records
