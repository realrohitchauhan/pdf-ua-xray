# SPEC — PDF-UA X-Ray

**PDF-UA X-Ray** is a 100% client-side browser preflight inspector and quick-fix workbench for **PDF/UA-1 (ISO 14289-1)**, **European Accessibility Act (EAA)**, and **WCAG 2.2 AA** compliance.

---

## 1. Zero-Backend Invariant (Non-Negotiable)

- All PDF parsing, structure tree inspection, canvas rendering, contrast sampling, metadata patching, and JSON/HTML report generation execute strictly inside browser memory.
- **Zero file uploads**, **zero backend APIs**, **zero telemetry**, **zero external font or CDN network requests**.
- Runtime dependencies are bundled locally (`pdf-lib`, `pdfjs-dist` with local worker via `?url`, `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`).
- Only passive documentation/issue links (e.g., GitHub Issues anchor) may point externally; the application never performs background network calls (`fetch`, `XHR`, `WebSocket`, `sendBeacon`).

---

## 2. Canonical Rule Message Contract

Every audit finding uses `formatRuleMessage()` in `src/core/types.ts`:

```text
[Rule ID] — What failed. Expected: X. Fix: Y.
```

---

## 3. Scope of Client-Side Checks (v1)

Statuses indicate current baseline coverage on `main` (`MVP`) vs planned hardening tickets tracked in `BOARD.md`.

### 3.1 Tag Tree & Logical Structure

| Rule ID | Standard / Clause | Scope | Status |
| :--- | :--- | :--- | :--- |
| `PDFUA-TAG-001` | ISO 14289-1 §7.1 | Verify `/MarkInfo /Marked true` and presence of `/StructTreeRoot` in catalog. | Implemented (`src/core/auditor.ts`) |
| `PDFUA-HEAD-001` | ISO 14289-1 §7.4.2 | Inspect `H1`–`H6` sequence in reading order: detect missing headings, non-`H1` start, and skipped levels (e.g., `H1 -> H3`). | Implemented (`src/core/auditor.ts`) |
| `PDFUA-TBL-001` | ISO 14289-1 §7.5 | Verify every non-artifact `/Table` contains `/TR` row elements. | Implemented (`src/core/auditor.ts`) |
| `PDFUA-TBL-002` | ISO 14289-1 §7.5 | Verify `/Table` declares `/TH` header cells. | Implemented (`src/core/auditor.ts`) |
| `PDFUA-TBL-003` | ISO 14289-1 §7.5 | Verify `/TH` header cells specify `/Scope` (`/Column`, `/Row`, `/Both`) or header IDs. | Planned (`C2`) |
| `PDFUA-LIST-001` | ISO 14289-1 §7.6 | Validate `/L` list hierarchy (`/LI` -> `/Lbl` / `/LBody`). | Planned (`C2`) |
| `RoleMap` resolution | ISO 14289-1 §7.1 | Resolve custom structure types via `/StructTreeRoot /RoleMap` with cycle protection. | Implemented (`src/core/auditor.ts`) |

### 3.2 Reading Order & Content Tagging

- **Implemented (`src/core/auditor.ts`)**:
  - Depth-first traversal of `/StructTreeRoot /K` assigning sequential `readingOrder` indices to readable content elements (`Figure`, `TH`, `TD`, `H1`–`H6`, `P`, `LI`, `Link`, `Caption`, leaf `Table`/text nodes).
  - `/Artifact` subtrees are tagged `info`, assigned `readingOrder: null`, and excluded from screen-reader flow.
  - Extracts `/A /BBox` layout boxes into normalized `[0..1]` top-left coordinates for canvas overlays.
  - Generates simulated linear NVDA / VoiceOver `ScreenReaderItem[]` flow.
- **Planned (`C2`)**:
  - Verify page `/Tabs /S` (structure order tabbing for interactive annotations/links).
  - Resolve integer MCID / `MCR` references against `pdfjs-dist` text-item coordinates when `/A /BBox` is omitted by authoring tools.
  - Detect untagged/orphan page content outside `/StructTreeRoot` (non-artifact content operators not linked to structure elements).

### 3.3 Alternative Text & Decorative Artifacts

- **Implemented (`src/core/auditor.ts`, `src/core/fixer.ts`)**:
  - `PDFUA-ALT-001` (ISO 14289-1 §7.3): Flags non-artifact `/Figure` nodes missing non-empty `/Alt`.
  - `/Artifact` elements are exempt from `/Alt` checks and never flagged as missing alt text.
  - Local Quick-Fix patches `/Alt` strings directly onto matching `/Figure` structure dictionaries via `pdf-lib`.
- **Planned (`C2`)**:
  - Check interactive `/Form` / `/Widget` annotations for accessible `/TU` tooltip descriptions (`PDFUA-FORM-001`).

### 3.4 Language & Document Metadata

- **Implemented (`src/core/auditor.ts`, `src/core/fixer.ts`)**:
  - `PDFUA-LANG-001` (ISO 14289-1 §7.2): Validates catalog `/Lang` presence and BCP-47 syntax (`en-US`, `de-DE`, etc.).
  - `PDFUA-TITLE-001` (ISO 14289-1 §7.1): Requires non-empty `/Title` / XMP `dc:title` and `/ViewerPreferences << /DisplayDocTitle true >>`.
  - `PDFUA-XMP-001` (ISO 14289-1 §5): Requires XMP `/Metadata` stream declaring `pdfuaid:part = "1"`.
  - Local Quick-Fix patches `/Title`, `/DisplayDocTitle`, `/Lang`, and uncompressed XMP packet (`pdfuaid:part=1`).
- **Planned (`C2`)**:
  - Detect compressed (`/FlateDecode`) XMP metadata decoding failures gracefully and validate inline `/Lang` attributes on non-default language runs.

### 3.5 Fonts & Unicode Mapping

- **Planned (`C3`)**:
  - `PDFUA-FONT-001` (ISO 14289-1 §7.21.4): Check every font dictionary referenced in page `/Resources /Font` for embedded font data (`/FontDescriptor` containing `/FontFile`, `/FontFile2`, or `/FontFile3`), exempting PDF/UA-disallowed unembedded Standard 14 fonts.
  - `PDFUA-FONT-002` (ISO 14289-1 §7.21.7): Verify `/ToUnicode` CMap presence or standard character encoding so assistive technology receives valid Unicode code points rather than PUA/garbled glyphs.

### 3.6 Basic Color Contrast (WCAG 2.2 AA)

- **Implemented (`src/core/contrast.ts`, `src/ui/PdfCanvasPanel.tsx`)**:
  - `WCAG-CONT-001` (WCAG 2.2 SC 1.4.3): Renders active page to `<canvas>` via `pdfjs-dist`, samples perimeter pixels around each text item box for background color and top 15% highest-contrast inner stroke pixels for foreground color, and evaluates luminance contrast (`>= 4.5:1` normal text, `>= 3.0:1` large text `>= 18pt` or `>= 14pt bold`).
- **Planned (`C3`)**:
  - Optional multi-page batch contrast sweep and explicit uncertainty/advisory flagging when text sits over complex gradients, photographs, or semi-transparent vector overlays.

### 3.7 Encrypted, Scanned & Malformed Edge-Case Handling

- **Current baseline**:
  - `auditor.ts` calls `PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })`; fatal errors are caught by `ErrorBoundary` or `PdfCanvasPanel` render error banner.
- **Planned (`C1`)**:
  - Pre-flight file classifier prior to deep structural audit:
    - **Malformed / Non-PDF (`PDFUA-PARSE-001`)**: Verify `%PDF-` header and catch corrupted xref/trailer exceptions cleanly into a structured report without crashing the workbench.
    - **Encrypted / Password-Protected (`PDFUA-SEC-001`)**: Detect `/Encrypt` dictionary, user-password lock, and restricted text-extraction permission bits (`P` flag), emitting an explicit non-compliant security/accessibility finding (`ISO 14289-1 §7.16`) and disabling incompatible Quick-Fix writes.
    - **Scanned / Image-Only (`PDFUA-SCAN-001`)**: Detect PDFs with zero text operators and full-page raster `/Image` XObjects across pages, surfacing an actionable OCR-required notice rather than misleadingly passing checks.

---

## 4. Out of Scope for v1

The following are explicitly **out of scope** for v1:

1. **Server-side or cloud-based OCR, AI alt-text generation, or remote file storage.**
2. **Rebuilding `/StructTreeRoot` from untagged PDFs or rewriting page content-stream `BDC`/`EMC` markers** (Quick-Fix in v1 is restricted to catalog metadata, `DisplayDocTitle`, `/Lang`, XMP `pdfuaid:part`, and existing `/Figure /Alt` attributes).
3. **Full Matterhorn Protocol / ISO 14289-1 100% machine-check parity** (e.g., XFA forms, JavaScript actions, 3D/multimedia/rich-media annotations, digital signature verification, full CFF/Type1 glyph program binary validation, PDF/A conversion).
4. **PDF/UA-2 (ISO 14289-2) / PDF 2.0 full namespace compliance** (v1 targets PDF/UA-1).
5. **Authentication, accounts, multi-user collaboration, or dark mode.**

---

## 5. Browser RAM Boundaries & Performance Budget

Because all work runs in browser memory without a server:

| Threshold | Behavior | Implementation |
| :--- | :--- | :--- |
| **`<= 50 MB`** | Standard immediate inspection & canvas contrast sampling. | Active (`src/App.tsx`) |
| **`> 50 MB` (Soft Warning)** | Display prominent yellow memory/latency warning banner; warn before multi-page heavy operations. | Active (`LARGE_FILE_THRESHOLD = 50 * 1024 * 1024`) |
| **`> 150 MB` (Hard Guard / Confirmation)** | Require explicit user confirmation before loading into `pdf-lib` + `pdfjs-dist` to avoid tab OOM crashes on typical 2–4 GB browser tab limits. | Planned (`C4`) |

### Memory Hygiene Rules

- Never keep redundant full-file `Uint8Array` clones in React state; reuse a single immutable source buffer and cleanly destroy `pdfjs-dist` `PDFDocumentLoadingTask` and `PDFPageProxy.cleanup()` on page turn/unmount (`C4`).
- Render only the active viewport page to `<canvas>` on demand (never rasterize all pages concurrently in memory); cap pixel ratio at `Math.min(window.devicePixelRatio || 1, 2)`.
- Offload heavy `pdf-lib` structural inspection / Quick-Fix re-serialization to a Web Worker (`C4`) so the UI remains responsive on large documents.
