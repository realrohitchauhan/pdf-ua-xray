# BOARD — PDF-UA X-Ray Delivery Plan

## Baseline Inventory (Existing on `main` at `e50ac37`)

Before `T0` formalized the coordination workflow, commit `e50ac37` landed a working MVP baseline on `main`:
- Core engine (`src/core/`): `types.ts`, `auditor.ts` (`TAG`, `LANG`, `TITLE`, `XMP`, `HEAD`, `ALT`, `TBL-001/002`, `RoleMap`, reading order, screen-reader flow), `contrast.ts` (WCAG 2.2 AA canvas sampler), `fixer.ts` (Title, `DisplayDocTitle`, `/Lang`, XMP `pdfuaid:part=1`, Figure `/Alt`), `reports.ts` (JSON & self-contained HTML), `samples.ts` (2 DEMO PDFs), `i18n.ts` (`EN/DE/FR/ES`).
- Workbench UI (`src/App.tsx`, `src/ui/*`, `src/components/ui/*`): 3-pane workbench (`TagTreePanel`, `PdfCanvasPanel`, `InspectorPanel`, `ErrorBoundary`), `>50 MB` warning banner, currently styled with `#1D4ED8` accent.
- Tests (`tests/core/auditor.test.ts`): 5 passing core unit tests.

The tickets below reconcile `T0` tooling/docs on top of `main` and break down the remaining core engine, workbench UI, QA, and documentation increments.

---

## Ticket Board

| ID | Title | Owner | Status | Branch / PR |
| :--- | :--- | :--- | :--- | :--- |
| **`T0`** | Repo Bootstrap, ESLint/Verify, CI & Coordination Docs | `DR` | Done | `dr/t0-bootstrap` (PR #1) |
| **`C1`** | [x] Encrypted, Scanned & Malformed PDF Edge-Case Classifier | `DR` | Done | `dr/c1-pdf-inspector` (PR #2) |
| **`C2`** | [x] MCID/Page Reading Order Mapping, `/Tabs /S`, List & Table Scope Checks | `DR` | Done | `dr/c2-deep-checks` (PR #4) |
| **`C3`** | [x] Font Embedding, `/ToUnicode` CMap Audit & Contrast Hardening | `DR` | Done | `dr/c3-next` (PR #5) |
| **`C4`** | [x] Browser RAM Boundaries (`150 MB` Guard), Buffer Reuse & Web Worker | `DR` | Done | `dr/c4-next` (PR #6) |
| **`U1`** | [x] Industrial Teal (`#0F766E`) Accent Alignment, Mobile & A11y Polish | `DR` | Done | `dr/u1-ui-craft-a11y` (PR #3) |
| **`U2`** | [x] `InspectorPanel` State Refactor & Synced 3-Pane Highlighting | `DR` | Done | `dr/u2-next` (PR #12) |
| **`U3`** | [x] Edge-Case Diagnostics UI & Font/Unicode Inspector Views | `DR` | Done | `dr/u3-next` (PR #7) |
| **`U4`** | [x] Workbench Keyboard Navigation, Tree `aria-expanded` & A11y Polish | `DR` | In Review | `dr/u4-next` (PR #8) |
| **`Q1`** | Adversarial PDF Fixture Matrix & Browser UI Verification | Unassigned | Blocked by `C1`–`C4`, `U1`–`U4` | — |
| **`Q2`** | Final `README.md` & Release Readiness Pass | Unassigned | Blocked by `Q1` | — |

---

## Detailed Ticket Definitions

### `T0` — Repo Bootstrap, ESLint/Verify, CI & Coordination Docs (`DR` — Done)
- Add ESLint v9 flat config (`eslint.config.js`), `tsconfig.test.json`, `typecheck` + `lint` + `verify` (`typecheck && lint && test && build`) in `package.json`.
- Add `.github/workflows/ci.yml` running `npm run verify` on PRs and pushes to `main`.
- Create `SPEC.md`, `AGENTS.md`, `BOARD.md`, and `HANDOFF.md`.
- Preserve existing MVP code cleanly (`#0F766E` alignment deferred to `U1`) and verify baseline core unit tests (`tests/core/types.test.ts` + `tests/core/auditor.test.ts`).

### `C1` — [x] Encrypted, Scanned & Malformed PDF Edge-Case Classifier (`DR` — In Review)
- Add pre-audit structural classifier in `src/core/` before running `auditPdfBytes`:
  - Malformed/corrupt/non-PDF bytes (`PDFUA-PARSE-001`) -> structured non-crashing `AuditReport`.
  - Encrypted/password-protected PDFs (`/Encrypt` dictionary, restricted accessibility extraction bits -> `PDFUA-SEC-001`), disabling incompatible Quick-Fix writes.
  - Scanned/image-only PDFs (zero text operators + raster `/Image` XObjects across pages -> `PDFUA-SCAN-001` with OCR remediation guidance).
- Add unit tests in `tests/core/` covering malformed, encrypted, and image-only synthetic PDF fixtures.

### `C2` — MCID/Page Reading Order Mapping, `/Tabs /S`, List & Table Scope Checks
- Resolve integer MCID / `MCR` references when `/A /BBox` is absent so reading-order boxes work on real-world tagged PDFs (InDesign, Word, LibreOffice).
- Check page `/Tabs /S`, `/TH /Scope` (`PDFUA-TBL-003`), `/L -> /LI -> /Lbl|/LBody` list nesting (`PDFUA-LIST-001`), and detect untagged/orphan page text outside `/StructTreeRoot`.
- Harden `RoleMap` resolution and cyclic `/K` / `/P` tree references against stack overflow.

### `C3` — Font Embedding, `/ToUnicode` CMap Audit & Contrast Hardening
- Inspect page `/Resources /Font` dictionaries for embedded font streams (`/FontFile`, `/FontFile2`, `/FontFile3`) -> `PDFUA-FONT-001`.
- Inspect `/ToUnicode` CMap and standard encoding coverage -> `PDFUA-FONT-002`.
- Add optional multi-page contrast sampling helper and confidence/advisory flag when text overlays complex raster/gradient backgrounds in `src/core/contrast.ts`.

### `C4` — Browser RAM Boundaries (`150 MB` Guard), Buffer Reuse & Web Worker
- Add `150 MB` hard-guard threshold in core/app load flow requiring confirmation before full parse.
- Eliminate redundant `pdfBytes.slice()` duplications on repeated zoom/page navigation; ensure `PDFPageProxy.cleanup()` and `loadingTask.destroy()` release memory deterministically.
- Offload heavy `auditPdfBytes` and `applyQuickFix` execution to a Web Worker so large PDFs do not freeze the main UI thread.

### `U1` — Industrial Teal (`#0F766E`) Accent Alignment & Report Styling
- Replace `#1D4ED8` / `#1E40AF` / `#EFF6FF` / `#93C5FD` cobalt tokens in `src/index.css`, `src/App.tsx`, `src/components/ui/*`, `src/ui/*`, and `src/core/reports.ts` with `#0F766E` (`#115E59` hover, `#F0FDFA` tint, `#99F6E4` border) per `AGENTS.md`.
- Preserve `#F1F5F9` proofing desk, `#FFFFFF` sheet, `#CBD5E1` borders, and `IBM Plex Sans` / `IBM Plex Mono`.

### `U2` — `InspectorPanel` State Refactor & Synced 3-Pane Highlighting
- Refactor `InspectorPanel.tsx` form sync and screen-reader interval cleanup so `react-hooks/set-state-in-effect` can be re-enabled as an ESLint error in `eslint.config.js`.
- Auto-scroll selected items into view across `TagTreePanel`, `PdfCanvasPanel`, and `InspectorPanel`.

### `U3` — Edge-Case Diagnostics UI & Font/Unicode Inspector Views
- Render clear, non-marketing status banners/cards for `PDFUA-PARSE-001`, `PDFUA-SEC-001`, `PDFUA-SCAN-001`, and `>150 MB` guard confirmation, disabling Quick-Fix when structurally unsupported.
- Display font embedding and `/ToUnicode` status rows in metadata summary / inspector.

### `U4` — Workbench Keyboard Navigation, Tree `aria-expanded` & A11y Polish
- Add `aria-expanded` and keyboard arrow navigation to `TagTreePanel` tree items, accessible live-region announcements for audit completion and Quick-Fix re-audit, and verified focus management across tabs/dialogs.

### `Q1` — Adversarial PDF Fixture Matrix & Browser UI Verification
- Expand `tests/core/` with adversarial PDF fixtures covering all rules (`TAG`, `LANG`, `TITLE`, `XMP`, `HEAD`, `ALT`, `TBL`, `LIST`, `FONT`, `CONT`, `SEC`, `SCAN`, `PARSE`) and Quick-Fix roundtrips.
- Run headless browser UI verification confirming zero network requests (`fetch`/`XHR` audit), no console/runtime errors, and working 3-pane interactions.

### `Q2` — Final `README.md` & Release Readiness Pass
- Update `README.md` with complete rule catalog, `npm run verify` usage, RAM limits, architecture overview, and links to `SPEC.md` / `BOARD.md`.
