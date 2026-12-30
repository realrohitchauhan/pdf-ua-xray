# HANDOFF — Cross-Account Session Log

This log coordinates work between **Account 1 (`RC`)** and **Account 2 (`DR`)** on `realrohitchauhan/pdf-ua-xray`.

## Protocol

1. Before starting a ticket, read the latest entry here, `BOARD.md`, and open PRs (`gh pr list --state open`).
2. Never start work directly on `main`; create `<agent>/<ticket>-<slug>`.
3. Append a new entry at the bottom (or top — keep chronological order below) when opening a PR or handing off.
4. Always record the exact command output of `npm run verify`.

---

## Session Entry Template

```markdown
### YYYY-MM-DD — `<Ticket ID>` (`<RC | DR>`) — `<Short Title>`
- **Branch / PR**: `<branch>` -> PR `#<number>` (`<status>`)
- **Summary**:
  - Bullet list of concrete changes made.
- **Files Changed**:
  - `path/to/file` — short reason.
- **Verification**:
  - `npm run verify` -> pass/fail (`typecheck`, `lint`, `test` X/X, `build`).
- **Known Gaps / Notes for Next Agent**:
  - Specific follow-ups or assumptions.
- **Recommended Next Ticket**: `<Ticket ID>`
```

---

## Session Log

### 2026-12-27 — `T0` (`DR`) — Repo Bootstrap, Tooling, CI & Coordination Docs
- **Branch / PR**: `dr/t0-bootstrap` -> PR pending creation to `main`
- **Baseline Observed on `main` (`e50ac37`)**:
  - `main` already contained a working MVP workbench (`src/App.tsx`, `src/core/*`, `src/ui/*`, `src/components/ui/*`, `tests/core/auditor.test.ts` with 5 passing tests).
  - Tooling gaps on `main`: no ESLint config/dependencies (`lint` was `tsc --noEmit` on an empty root `tsconfig.json`), no `typecheck` or `verify` script, no `.github/workflows/ci.yml`, and no coordination docs (`SPEC.md`, `AGENTS.md`, `BOARD.md`, `HANDOFF.md`).
  - Per user direction, `T0` kept the existing MVP code intact, deferred the `#1D4ED8` -> `#0F766E` accent migration to Ticket `U1`, and recorded MVP baseline vs remaining scope in `BOARD.md`.
- **Summary**:
  - Configured ESLint 9 flat config (`eslint.config.js`) with `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, and `eslint-plugin-react-refresh`.
  - Fixed a 1-line dead assignment (`headingFailed = true`) flagged by ESLint `no-useless-assignment` in `src/core/auditor.ts`.
  - Added `tsconfig.test.json` referenced from `tsconfig.json` so `tsc -b` typechecks `src/`, config files, and `tests/`.
  - Updated `package.json` with `typecheck`, `lint`, `test`, `build`, and `verify` (`npm run typecheck && npm run lint && npm test && npm run build`).
  - Added `.github/workflows/ci.yml` running `npm run verify` on PRs and pushes to `main`.
  - Authored `SPEC.md`, `AGENTS.md`, `BOARD.md`, and `HANDOFF.md`.
  - Added baseline unit test `tests/core/types.test.ts` covering `formatRuleMessage()` in `src/core/types.ts`.
- **Files Changed**:
  - `package.json`, `package-lock.json` — ESLint devDependencies + `typecheck`/`lint`/`verify` scripts.
  - `eslint.config.js` — ESLint flat config (with `react-hooks/set-state-in-effect` temporarily `off` pending Ticket `U2` refactor in `InspectorPanel.tsx`).
  - `tsconfig.json`, `tsconfig.test.json` — include `tests/` in `tsc -b`.
  - `.github/workflows/ci.yml` — CI pipeline executing `npm run verify`.
  - `src/core/auditor.ts` — scoped `headingFailed` cleanly inside non-empty headings branch.
  - `tests/core/types.test.ts` — baseline unit test for `src/core/types.ts`.
  - `SPEC.md`, `AGENTS.md`, `BOARD.md`, `HANDOFF.md` — repo coordination docs.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .`, `vitest run`: 2 files / 6 tests passed, `vite build`).
- **Known Gaps / Notes for Next Agent**:
  - `eslint.config.js` disables `react-hooks/set-state-in-effect` solely because `src/ui/InspectorPanel.tsx` uses `useEffect` to sync form fields on `report` change; Ticket `U2` should refactor that state and re-enable the rule.
  - UI still uses `#1D4ED8` cobalt from the MVP commit; Ticket `U1` aligns tokens to `#0F766E`.
  - Core engine still lacks encrypted/scanned/malformed PDF pre-classification (`C1`), MCID/reading-order mapping (`C2`), and font/`/ToUnicode` checks (`C3`).
- **Recommended Next Ticket**: `C1` (Core edge-case classifier) and/or `U1` (Teal `#0F766E` accent alignment — independent files, safe to run in parallel across accounts).

### 2026-12-27 — `C1` (`DR`) — Encrypted, Scanned & Malformed PDF Edge-Case Classifier
- **Branch / PR**: `dr/c1-pdf-inspector` -> PR pending creation to `main`
- **Summary**:
  - Added pre-audit structural classifier (`src/core/classifier.ts`) with `precheckPdfBytes`, `classifyLoadedPdf`, and `classifyPdfBytes`.
  - Malformed/corrupt/non-PDF inputs (empty, missing `%PDF-`, broken xref/catalog/page tree) now return a structured `AuditReport` with `PDFUA-PARSE-001` instead of throwing uncaught exceptions.
  - Encrypted/password-protected PDFs (`/Encrypt` dictionary, `P` flag bit 10 accessibility extraction check) return `PDFUA-SEC-001` with `quickFixSupported: false`, and `applyQuickFix()` in `src/core/fixer.ts` explicitly rejects malformed or encrypted PDFs.
  - Scanned/image-only PDFs (raster `/Image` XObjects with zero extractable text operators across pages) emit `PDFUA-SCAN-001` with OCR remediation guidance and `quickFixSupported: false`.
  - Extended `src/core/types.ts` with `"security"` in `AuditCategory`, `PdfEdgeCaseKind`, `PdfPreflightClassification`, optional `classification` on `AuditReport`, and optional `isEncrypted` / `isScannedImageOnly` / `isMalformed` / `quickFixSupported` flags on `PdfMetadataSummary` (backward-compatible with existing UI).
  - Added 5 unit tests with synthetic PDF fixtures in `tests/core/classifier.test.ts`.
- **Files Changed**:
  - `src/core/types.ts` — added `PdfEdgeCaseKind`, `PdfPreflightClassification`, `"security"` category, and optional edge-case flags.
  - `src/core/classifier.ts` — client-side pre-audit classifier for malformed, encrypted, and scanned PDFs.
  - `src/core/auditor.ts` — integrated `precheckPdfBytes`, `hasRawEncryptMarker`, and `classifyLoadedPdf` into `auditPdfBytes`.
  - `src/core/fixer.ts` — blocked `applyQuickFix` on malformed or encrypted PDFs.
  - `tests/core/classifier.test.ts` — synthetic fixtures & assertions for `PDFUA-PARSE-001`, `PDFUA-SEC-001`, `PDFUA-SCAN-001`, untagged text, and compliant PDFs.
  - `BOARD.md`, `HANDOFF.md` — updated ticket status and session handoff log.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .`, `vitest run`: 3 files / 11 tests passed, `vite build`).
- **Known Gaps / Notes for Next Agent**:
  - `U3` can now consume `report.classification` and `report.metadata.quickFixSupported` to render edge-case diagnostic banners and disable Quick-Fix in the UI once `C3` is also complete.
- **Recommended Next Ticket**: `C2` (MCID/Page reading order mapping, `/Tabs /S`, list & table scope checks) or `U1` (Teal `#0F766E` accent alignment).

### 2026-12-27 — `U1` (`DR`) — Industrial Teal (`#0F766E`), Mobile 375px & Keyboard/A11y Fixes
- **Branch / PR**: `dr/u1-ui-craft-a11y` -> PR pending creation to `main`
- **Summary**:
  - Migrated all cobalt `#1D4ED8` / `#1E40AF` / `#EFF6FF` / `#93C5FD` / `--color-accent-cobalt` tokens to `#0F766E` (`#115E59` hover, `#F0FDFA` tint, `#99F6E4` border, `--color-accent-teal`) across `src/index.css`, `src/components/ui/*`, `src/App.tsx`, `src/ui/*`, and `src/core/reports.ts`.
  - Fixed mobile (`375px`) vertical clipping by updating `App.tsx` root and `<main>` to `min-h-screen lg:h-screen` and `lg:overflow-hidden`.
  - Added global `Escape` (clear active tag/issue selection & drag state) and `Ctrl+K` / `Cmd+K` (focus `#issue-search-input` in Issues tab) keyboard shortcuts in `src/App.tsx` and `src/ui/InspectorPanel.tsx`.
  - Upgraded `src/ui/TagTreePanel.tsx` to `role="tree"` / `role="group"` / `role="treeitem"` with `aria-expanded`, `aria-selected`, `ArrowLeft`/`ArrowRight` expand/collapse, and a real keyboard-accessible `<button>` for the chevron toggle.
  - Added `aria-pressed` to locale switcher, filter pills, and language preset buttons; `aria-label` to canvas overlay buttons (`src/ui/PdfCanvasPanel.tsx`); and `focus-visible:ring-2 focus-visible:ring-[#0F766E]` across interactive controls and `TabsContent`.
- **Files Changed**:
  - `src/index.css`, `src/components/ui/button.tsx`, `src/components/ui/badge.tsx`, `src/components/ui/input.tsx`, `src/components/ui/tabs.tsx`, `src/core/reports.ts` — `#0F766E` teal token migration + tab focus rings.
  - `src/App.tsx` — mobile scroll layout, `Esc` / `Ctrl+K` shortcuts, locale `aria-pressed` + focus rings, teal drag overlay & footer link.
  - `src/ui/TagTreePanel.tsx` — `role="tree"` / `role="treeitem"` / `aria-expanded`, accessible chevron button, arrow-key expand/collapse, teal selection.
  - `src/ui/PdfCanvasPanel.tsx` — teal overlays + `aria-label` and `focus-visible` rings.
  - `src/ui/InspectorPanel.tsx` — `#issue-search-input` (`Ctrl+K`), teal accents, `aria-pressed` + `focus-visible` rings.
  - `BOARD.md`, `HANDOFF.md` — updated `U1` status and handoff entry.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .`, `vitest run`: 2 files / 6 tests passed, `vite build`).
- **Known Gaps / Notes for Next Agent**:
  - `U2` (`InspectorPanel` `useEffect` state refactor + 3-pane scroll-into-view) and `U4` (up/down roving tabindex in `TagTreePanel` + live-region announcements) remain open.
- **Recommended Next Ticket**: `U2` or `C2`.

### 2026-12-27 — `C2` (`DR`) — Deep PDF/UA Rule Checks, MCID Mapping & Cycle Hardening
- **Branch / PR**: `dr/c2-deep-checks` -> PR pending creation to `main`
- **Summary**:
  - Added `src/core/mcid.ts` to parse page content streams (`BDC`/`BMC`/`EMC`, CTM/text matrices, `Tj`/`TJ`/`re`/`Do`) for `(page, MCID)` bounding boxes & text previews when `/A /BBox` is absent, plus orphan/untagged text detection (`PDFUA-TAG-002`) and `/TH /Scope` attribute extraction (`PDFUA-TBL-003`).
  - Added `src/core/fonts.ts` to inspect `/Resources /Font` dictionaries for embedded glyph streams (`/FontFile*` / `Type3` `/CharProcs` -> `PDFUA-FONT-001`) and `/ToUnicode` CMap / standard Unicode encoding coverage (`PDFUA-FONT-002`).
  - Hardened `src/core/auditor.ts` `RoleMap` resolution (32-hop cap + cycle set) and `extractTagTree` (`WeakSet<PDFDict>` + `MAX_TREE_DEPTH = 256`) against cyclic `/K` / `RoleMap` structures.
  - Added `PDFUA-TBL-003` (`/TH /Scope`), `PDFUA-LIST-001` (`/L -> /LI -> /Lbl|/LBody`), `PDFUA-TABS-001` (page `/Tabs /S`), `PDFUA-ORDER-001` (tag tree vs visual Y-order inversions), `PDFUA-TAG-002` (orphan page text), `PDFUA-LANG-002` (span/element `/Lang` overrides), `PDFUA-FONT-001`, and `PDFUA-FONT-002`.
  - Updated `buildCompliantSamplePdf()` in `src/core/samples.ts` to declare `/Tabs /S` and `/Scope /Column` on `/TH` cells.
  - Added 8 unit tests in `tests/core/c2-deep-checks.test.ts` covering pass/fail fixtures for all new rules and cyclic tree hardening.
- **Files Changed**:
  - `src/core/mcid.ts` — MCID/MCR content-stream bounding-box & orphan text scanner + `/TH /Scope` helper.
  - `src/core/fonts.ts` — Font embedding & `/ToUnicode` CMap inspector.
  - `src/core/auditor.ts` — Integrated MCID fallback, cycle hardening, and `C2` deep checks.
  - `src/core/samples.ts` — Added `/Tabs /S` and `/TH /Scope /Column` to compliant DEMO sample.
  - `tests/core/c2-deep-checks.test.ts` — 8 synthetic pass/fail unit tests for `C2` rules.
  - `BOARD.md`, `HANDOFF.md` — Ticket status & handoff log.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .`, `vitest run`: 3 files / 14 tests passed, `vite build`).
- **Known Gaps / Notes for Next Agent**:
  - `C2` touches only `src/core/*`, `tests/core/*`, `BOARD.md`, and `HANDOFF.md` so it stays conflict-free with open `U1` and `C1` PRs.
- **Recommended Next Ticket**: `C3` / `U2` (once `C1` and `U1` are merged).

### 2026-12-28 — `C3` (`DR`) — Font Embedding, `/ToUnicode` CMap Audit & Contrast Hardening
- **Branch / PR**: `dr/c3-next` -> PR pending creation to `main`
- **Summary**:
  - Added `src/core/fonts.ts` (`inspectDocumentFonts`) inspecting page `/Resources /Font` dictionaries for embedded glyph streams (`/FontFile`, `/FontFile2`, `/FontFile3`, or `/Type3` `/CharProcs` -> `PDFUA-FONT-001`) and `/ToUnicode` CMap / standard Unicode encoding coverage (`PDFUA-FONT-002`).
  - Wired `PDFUA-FONT-001` and `PDFUA-FONT-002` into `auditPdfBytes` in `src/core/auditor.ts`.
  - Extended `ContrastMeta` in `src/core/types.ts` with optional `confidence`, `advisory`, and `bgVariance` fields.
  - Hardened `src/core/contrast.ts`: extracted `samplePixelBufferContrast`, added background variance detection (`COMPLEX_BG_VARIANCE_THRESHOLD = 25`) emitting `confidence: "low"` advisories (`warn`) on borderline complex raster/gradient backgrounds, and added `sampleMultiPageContrast` for sequential multi-page contrast sweeps.
  - Added 4 unit tests in `tests/core/c3-fonts-contrast.test.ts` covering embedded vs unembedded fonts, `/ToUnicode` vs `Identity-H` / custom `/Differences`, complex background variance advisories, and multi-page contrast aggregation.
- **Files Changed**:
  - `src/core/fonts.ts` — font embedding & `/ToUnicode` CMap inspector.
  - `src/core/contrast.ts` — pixel-buffer sampler, complex-background variance advisory, and `sampleMultiPageContrast`.
  - `src/core/types.ts` — optional `confidence`, `advisory`, `bgVariance` on `ContrastMeta`.
  - `src/core/auditor.ts` — integrated `PDFUA-FONT-001` and `PDFUA-FONT-002`.
  - `tests/core/c3-fonts-contrast.test.ts` — 4 unit tests for `C3`.
  - `BOARD.md`, `HANDOFF.md` — ticket status & handoff log.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .`, `vitest run`: 4 files / 15 tests passed, `vite build`).
- **Known Gaps / Notes for Next Agent**:
  - `U3` can now consume `PDFUA-FONT-001`/`PDFUA-FONT-002` and `ContrastMeta.advisory` once `U1` and `C2` PRs are also merged.
- **Recommended Next Ticket**: `C4` (Browser RAM `150 MB` guard & Web Worker) or `U2` (`InspectorPanel` state refactor).

### 2026-12-28 — `C4` (`DR`) — Browser RAM Boundaries (`150 MB` Guard), Buffer Reuse & Web Worker
- **Branch / PR**: `dr/c4-next` -> PR #6 (`merged`)
- **Summary**:
  - Added `src/core/memory.ts` with `LARGE_FILE_WARNING_BYTES` (`50 MB`), `HARD_GUARD_FILE_BYTES` (`150 MB`), `assessPdfMemory()`, `createTransferableBufferCopy()`, `toStandaloneArrayBuffer()`, `cleanupPdfPage()`, and `destroyPdfLoadingTask()`.
  - Added `src/core/workerProtocol.ts` (`PdfWorkerRequest` / `PdfWorkerResponse` / `executePdfWorkerRequest`), `src/core/pdfWorker.ts` (locally bundled Vite module worker `dist/assets/pdfWorker-*.js`), and `src/core/pdfWorkerClient.ts` (`createPdfWorkerClient`, `auditPdfInWorker`, `applyQuickFixInWorker`, `terminatePdfWorker`) with zero-copy `ArrayBuffer` transfers and clean main-thread fallback when `Worker` is unavailable or fails.
  - Updated `src/ui/PdfCanvasPanel.tsx` to split document loading (`[pdfBytes]`) from page rendering (`[loadedDoc, pdfBytes, currentPage, zoom, onContrastSampled]`), eliminating redundant `pdfBytes.slice()` and re-parsing on zoom/page navigation while calling `cleanupPdfPage()` and `destroyPdfLoadingTask()` deterministically.
  - Updated `src/App.tsx` and `src/core/i18n.ts` to run `auditPdfInWorker` / `applyQuickFixInWorker` and gate files `>150 MB` with an accessible inline `role="alertdialog"` confirmation banner before calling `file.arrayBuffer()`.
  - Preserved all `U1` (`#0F766E`, mobile 375px layout, `Esc`/`Ctrl+K`, `role="tree"` ARIA), `C1`, `C2`, and `C3` behavior and the zero-backend invariant.
  - Added 7 unit tests in `tests/core/c4-memory-worker.test.ts` covering RAM tiers, buffer copy/reuse, idempotent cleanup, worker audit/quick-fix roundtrips, `C1` malformed handling, main-thread fallback, request correlation, and worker termination.
- **Files Changed**:
  - `src/core/memory.ts` — RAM threshold classifier, buffer copy/reuse, and PDF.js cleanup helpers.
  - `src/core/workerProtocol.ts` — pure worker message types and shared executor.
  - `src/core/pdfWorker.ts` — Vite module Web Worker entrypoint.
  - `src/core/pdfWorkerClient.ts` — lazy worker client with transferable buffers and fallback.
  - `src/ui/PdfCanvasPanel.tsx` — cached `PDFDocumentProxy` across zoom/page changes and deterministic cleanup.
  - `src/App.tsx`, `src/core/i18n.ts` — `>150 MB` hard-guard confirmation banner and worker integration.
  - `tests/core/c4-memory-worker.test.ts` — 7 unit tests for `C4`.
  - `BOARD.md`, `HANDOFF.md` — marked `C3` Done (PR #5) and logged `C4` handoff.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .`, `vitest run`: 6 files / 30 tests passed, `vite build` emitting `dist/assets/pdfWorker-BShNPb0y.js`).
- **Known Gaps / Notes for Next Agent**:
  - `U2` (`InspectorPanel` `useEffect` refactor & synced 3-pane highlighting), `U3` (edge-case diagnostics UI & font/Unicode inspector), and `U4` (keyboard roving tabindex & live-region announcements) remain ready.
- **Recommended Next Ticket**: `U2` or `U3`.

### 2026-12-29 — `U2` (`DR`) — `InspectorPanel` State Refactor & Synced 3-Pane Highlighting
- **Branch / PR**: `dr/u2-next` -> PR #12 (`merged`)
- **Summary**:
  - Added pure derived Quick-Fix form and Screen-Reader playback helpers in `src/ui/inspectorState.ts` so `InspectorPanel.tsx` derives form defaults from `report.metadata`, preserves user edits across `mergeContrastFindings`, resets cleanly on new document/re-audit loads, and steps screen-reader playback via `setTimeout` without synchronous `setState` in `useEffect`.
  - Removed the temporary `"react-hooks/set-state-in-effect": "off"` override in `eslint.config.js` (now enforced as `"error"`), and eliminated the synchronous `setLoadedDoc(null)` call inside `PdfCanvasPanel.tsx`'s load `useEffect` (deriving `activeDoc`, `activePageDims`, and `activeRenderError` from `pdfBytes`).
  - Added pure 3-pane selection sync, tree ancestor auto-expansion, and safe `scrollIntoView` helpers in `src/ui/paneSync.ts`.
  - Wired bidirectional 3-pane highlighting and `scrollIntoView({ block: "nearest", inline: "nearest" })` across `TagTreePanel.tsx` (auto-expanding collapsed ancestor nodes when `selectedTagId` targets a descendant), `PdfCanvasPanel.tsx` (scrolling active fail/reading-order overlays once page dimensions resolve), and `InspectorPanel.tsx` (scrolling selected issues, active/stepped Screen-Reader items as keyboard-accessible `<button>` rows, and focused Quick-Fix `/Figure` alt-text inputs).
  - Updated `src/App.tsx` selection handlers so tags, issues (clearing stale `selectedTagId` on document/contrast issues), Screen-Reader rows/playback, and Quick-Fix `/Figure` inputs stay synchronized across all 3 panes while preserving `U1` (`#0F766E`, mobile 375px layout, `Esc`/`Ctrl+K`, `role="tree"` ARIA) and `C1`–`C4` (`150 MB` guard, Web Worker flow).
  - Added 6 unit tests in `tests/ui/u2-sync-state.test.ts` covering derived Quick-Fix draft persistence/reset, Screen-Reader playback & tag sync, ancestor auto-expansion, safe `scrollIntoView` fallback, cross-pane selection payloads, and React SSR markup verification.
- **Files Changed**:
  - `eslint.config.js` — enforced `"react-hooks/set-state-in-effect": "error"`.
  - `src/ui/inspectorState.ts` — pure Quick-Fix form and Screen-Reader playback state helpers.
  - `src/ui/paneSync.ts` — 3-pane sync, ancestor auto-expansion, and safe `scrollIntoView` helpers.
  - `src/ui/InspectorPanel.tsx` — derived form/playback state, keyboard-accessible Screen-Reader rows, and 3-tab auto-scroll.
  - `src/ui/TagTreePanel.tsx` — lifted collapse state for ancestor auto-expansion and auto-scroll on `selectedTagId`.
  - `src/ui/PdfCanvasPanel.tsx` — derived doc/page/error guards without `set-state-in-effect` and overlay auto-scroll.
  - `src/App.tsx` — wired 3-pane selection handlers across tree, canvas, screen reader, and Quick-Fix alt inputs.
  - `tests/ui/u2-sync-state.test.ts` — 6 unit tests for `U2`.
  - `BOARD.md`, `HANDOFF.md` — marked `C4` Done (PR #6), set `U2` In Review (`dr/u2-next`), and logged handoff.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .` with `react-hooks/set-state-in-effect: error`, `vitest run`: 7 files / 36 tests passed, `vite build`).
- **Known Gaps / Notes for Next Agent**:
  - `U3` (edge-case diagnostics UI & font/Unicode inspector views) and `U4` (roving arrow-key navigation across `TagTreePanel` items & live-region announcements) remain open.
- **Recommended Next Ticket**: `U3` or `U4`.

### 2026-12-28 — `U3` (`DR`) — Edge-Case Diagnostics UI & Font/Unicode Inspector Views
- **Branch / PR**: `dr/u3-next` -> PR #7 (`rebased onto main after C4 PR #6 and U2 PR #12`)
- **Summary**:
  - Added `src/core/diagnostics.ts` with pure helpers (`HIGH_MEMORY_GUARD_BYTES` = 150 MB, `requiresHighMemoryGuard`, `getEdgeCaseDiagnostic`, `isQuickFixSupported`, `summarizeFontStatus`) supporting both live reports and fallback detection from imported JSON reports.
  - Moved `FontAuditEntry` to `src/core/types.ts` (re-exported from `src/core/fonts.ts`) and attached `fonts: docFonts` to `AuditReport` in `src/core/auditor.ts`.
  - Added localized `EN`/`DE`/`FR`/`ES` strings in `src/core/i18n.ts` for malformed/encrypted/scanned diagnostics, `>150 MB` RAM guard, font embedding & `/ToUnicode` status labels, and contrast low-confidence advisories.
  - Created flat, light-mode `src/ui/EdgeCaseBanner.tsx` exporting `EdgeCaseBanner` (`role="alert"`, `PDFUA-PARSE-001` / `PDFUA-SEC-001` / `PDFUA-SCAN-001`) and `HighMemoryGuardBanner` (`role="alertdialog"` for `>150 MB` files before `file.arrayBuffer()`, displaying estimated peak RAM from `assessPdfMemory`).
  - Updated `src/ui/TagTreePanel.tsx` to display `Font Embedding` and `/ToUnicode CMap` metadata summary rows while preserving `U2` ancestor auto-expansion and auto-scroll.
  - Updated `src/ui/InspectorPanel.tsx` to render `EdgeCaseBanner` in Issues & Quick-Fix tabs, disable Quick-Fix form fields (`<fieldset>`) and action buttons when structurally unsupported, show the `Font Embedding & /ToUnicode Status` inspector card, and render `C3` low-confidence contrast advisories while preserving `U2` derived state (`inspectorState.ts`) and 3-pane sync (`paneSync.ts`).
  - Wired `HighMemoryGuardBanner`, `EdgeCaseBanner`, `Escape` dismissal, and `isQuickFixSupported` handler guards alongside `C4` (`assessPdfMemory` + Web Worker) and `U2` (`paneSync`) in `src/App.tsx`.
  - Added 5 unit tests in `tests/core/u3-diagnostics.test.ts` covering the `>150 MB` guard boundary, malformed/encrypted/scanned diagnostics & Quick-Fix gating, imported JSON fallback, font embedding / `/ToUnicode` states, and `EN`/`DE`/`FR`/`ES` i18n coverage.
- **Files Changed**:
  - `src/core/types.ts`, `src/core/fonts.ts`, `src/core/auditor.ts` — expose `FontAuditEntry` and `report.fonts`.
  - `src/core/diagnostics.ts` — pure diagnostic, Quick-Fix guard, RAM threshold, and font summary helpers.
  - `src/core/i18n.ts` — `EN`/`DE`/`FR`/`ES` strings for `U3`.
  - `src/ui/EdgeCaseBanner.tsx` — flat diagnostic & `>150 MB` guard confirmation banners.
  - `src/ui/TagTreePanel.tsx`, `src/ui/InspectorPanel.tsx`, `src/App.tsx` — wired banners, Quick-Fix disabling, contrast advisory, and font/Unicode views.
  - `tests/core/u3-diagnostics.test.ts` — 5 unit tests for `U3`.
  - `BOARD.md`, `HANDOFF.md` — marked `U2` Done (PR #12), set `U3` In Review (PR #7), and logged handoff.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .`, `vitest run`: 8 files / 41 tests passed, `vite build`).
- **Known Gaps / Notes for Next Agent**:
  - `U4` (keyboard roving tabindex & live-region announcements) remains ready.
- **Recommended Next Ticket**: `U4`.

### 2026-12-28 — `U4` (`DR`) — Workbench Keyboard Navigation, Tree `aria-expanded` & A11y Polish
- **Branch / PR**: `dr/u4-next` -> PR #8 (`rebased onto main after U2 PR #12 and U3 PR #7`)
- **Summary**:
  - Added pure WAI-ARIA TreeView navigation helpers in `src/ui/treeNav.ts` (`flattenVisibleTree`, `resolveActiveTreeId`, `resolveTreeKeyAction`) supporting `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`, `Home`/`End`, `*` expand-siblings, `Enter`/`Space` select, single-character type-ahead, and cyclic `TagNode` safety.
  - Updated `src/ui/TagTreePanel.tsx` to combine `U4` roving `tabIndex={0 | -1}`, `aria-level`, `aria-posinset`, `aria-setsize`, and full WAI-ARIA keyboard navigation with `U2` ancestor auto-expansion (`paneSync.ts`) and auto-scroll, plus `U3` font embedding / `/ToUnicode` metadata rows.
  - Added `src/ui/announcements.ts` (`formatAuditAnnouncement`, `formatActionErrorAnnouncement`) and wired a skip link (`#workbench-main`), polite `role="status"` and assertive `role="alert"` live regions, `stringsRef`, `aria-busy` on `<main>`, landmark `aria-label`s, and double-rAF `Ctrl+K` search focus in `src/App.tsx`.
  - Updated `src/ui/InspectorPanel.tsx` with landmark `aria-label`s, severity filter group (`role="group"`), matching-issue count live region, empty-filter state, `aria-pressed` on issue cards and Screen-Reader play toggle, `<ol aria-label>`, Quick-Fix focus restoration (`applyBtnRef`) & `aria-busy`, while preserving `U2` derived state/scroll and `U3` `EdgeCaseBanner` / font inspector.
  - Updated `src/ui/PdfCanvasPanel.tsx` (`aria-label` landmark, `aria-pressed` on overlay toggles) and `src/ui/ErrorBoundary.tsx` (`role="alert"`, `aria-labelledby`/`aria-describedby`).
  - Added 8 unit & SSR ARIA tests in `tests/ui/u4-a11y.test.ts`.
- **Files Changed**:
  - `src/ui/treeNav.ts`, `src/ui/announcements.ts` — pure tree navigation & announcement helpers.
  - `src/ui/TagTreePanel.tsx` — roving tabindex, WAI-ARIA tree attributes, keyboard nav, `U2` ancestor auto-expand & `U3` font rows.
  - `src/ui/InspectorPanel.tsx` — ARIA landmarks, live filter announcement, `aria-pressed`, Quick-Fix focus recovery.
  - `src/ui/PdfCanvasPanel.tsx`, `src/ui/ErrorBoundary.tsx`, `src/App.tsx`, `src/core/i18n.ts` — landmarks, live regions, skip link, and localized strings.
  - `tests/ui/u4-a11y.test.ts` — 8 unit & SSR ARIA tests.
  - `BOARD.md`, `HANDOFF.md` — marked `U3` Done (PR #7), set `U4` In Review (PR #8), and logged handoff.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .` with `react-hooks/set-state-in-effect: error`, `vitest run`: 9 files / 49 tests passed, `vite build`).
- **Known Gaps / Notes for Next Agent**:
  - `Q1` (adversarial PDF fixture matrix & browser QA) and `Q2` (final `README.md`) remain ready.
- **Recommended Next Ticket**: `Q1`.

### 2026-12-28 — `Q1` (`DR`) — Adversarial PDF Fixture Matrix & Browser UI Verification
- **Branch / PR**: `dr/q1-next` -> PR #9 (`rebased onto main after C4 PR #6, U2 PR #12, U3 PR #7, and U4 PR #8`)
- **Summary**:
  - Added `tests/core/q1-adversarial-matrix.test.ts` (14 new tests) covering all rule families (`PDFUA-TAG-001/002`, `PDFUA-LANG-001/002`, `PDFUA-TITLE-001`, `PDFUA-XMP-001`, `PDFUA-HEAD-001`, `PDFUA-ALT-001`, `PDFUA-TBL-001/002/003`, `PDFUA-LIST-001`, `PDFUA-TABS-001`, `PDFUA-ORDER-001`, `PDFUA-FONT-001/002`, `WCAG-CONT-001`, `PDFUA-SEC-001`, `PDFUA-SCAN-001`, `PDFUA-PARSE-001`), FlateDecode streams, `PDFHexString` values, multi-column layout order, cyclic `/K` Quick-Fix safety, XSS escaping in HTML report exports, and a static zero-backend invariant guard over `src/`.
  - Fixed 5 real bugs discovered during the QA sweep:
    1. `src/core/auditor.ts`: guarded `pdfBBoxToNormalized` against zero/non-finite page dimensions (prevented `NaN`/`Infinity` bboxes on `[0,0,0,0]` MediaBox) and unescaped XML entities in XMP `<dc:title>`.
    2. `src/core/fixer.ts`: added `WeakSet<PDFDict>` + `MAX_TREE_DEPTH = 256` cycle guard in `patchFigureAltTexts` and added `PDFHexString` decoding for existing catalog `/Lang`.
    3. `src/core/classifier.ts`: added `hasNonWhitespaceTextOperator` so whitespace-only `(   ) Tj` / `<2020> Tj` ops do not falsely suppress `PDFUA-SCAN-001`.
    4. `index.html`: added inline `data:image/svg+xml` teal favicon to eliminate the `/favicon.ico` 404 console error with zero external requests.
    5. `src/core/samples.ts`: darkened `muted` in `buildCompliantSamplePdf()` (`rgb(0.31,0.36,0.43)` -> `rgb(0.2,0.25,0.33)`) so anti-aliased `8.5pt` text stays above WCAG 2.2 AA `4.5:1` after PDF.js canvas rendering (`Sample: Compliant PDF/UA-1` now remains `PDF/UA-1 Preflight Ready`, `Fail 0`, `Score 96%`, `Pass 12` post-contrast sampling).
  - Verified headless browser UI against `vite preview` (`http://127.0.0.1:4173/`): zero console/page errors, zero external asset/CSS/CDN requests, direct 3-pane workbench with `#0F766E` teal accent, compliant/broken sample toggle, `TagTreePanel` `role="tree"`/`aria-expanded` selection, `Screen Reader` flow (24 items), `Quick-Fix` live re-audit (`Patched in memory`), `#issue-search-input` filtering, and `DE` <-> `EN` locale toggle.
- **Files Changed**:
  - `tests/core/q1-adversarial-matrix.test.ts` — 14 adversarial PDF, Quick-Fix, XSS, and zero-backend tests.
  - `src/core/auditor.ts` — XMP XML entity unescaping and zero-size MediaBox bbox guard.
  - `src/core/fixer.ts` — cyclic inline `/K` guard and `PDFHexString` `/Lang` decoding.
  - `src/core/classifier.ts` — reject whitespace-only text operators in scanned PDF detection.
  - `src/core/samples.ts` — darker `muted` text so compliant DEMO sample passes live WCAG canvas sampling.
  - `index.html` — inline SVG favicon (eliminates 404 console error).
  - `BOARD.md`, `HANDOFF.md` — marked `U4` Done (PR #8), set `Q1` In Review (PR #9), and logged Q1 session log.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .`, `vitest run`: 10 files / 63 tests passed, `vite build`).
- **Known Gaps / Notes for Next Agent**:
  - Complete `Q2` final `README.md` & release readiness pass (syncing `README.md` with `C4`, `U2`–`U4`, and `Q1`).
- **Recommended Next Ticket**: `Q2`.

### 2026-12-28 — `Q2` (`DR`) — Final `README.md` & Release Readiness Pass
- **Branch / PR**: `dr/q2-next` -> PR #10 (`rebased onto main after C4 #6, U2 #12, U3 #7, U4 #8, and Q1 #9`)
- **Summary**:
  - Rewrote `README.md` with the complete 20-rule catalog verified against `src/core/`, 3-pane workbench overview (covering `U2` bidirectional sync, `U3` edge-case diagnostics & font/`/ToUnicode` views, `U4` WAI-ARIA TreeView & live regions, and `C4` Web Worker + `>150 MB` guard), full architecture map (`src/core/`, `src/ui/`, `src/components/ui/`, `tests/core/`, `tests/ui/`), honest v1 out-of-scope limits, browser RAM boundaries (`<=50 MB` / `>50 MB` / `>150 MB`), local usage (`npm ci`, `npm run verify`, `npm run preview`), zero-backend privacy verification steps, and verified relative doc links (`SPEC.md`, `AGENTS.md`, `BOARD.md`, `HANDOFF.md`).
  - Audited `src/` for zero network APIs (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`) and audited docs for dead links and placeholder text (`TODO`/`FIXME`/`TBD`/`LIVE_URL`/`example.com`) — all clean.
  - Updated `BOARD.md` marking `T0` (#1), `C1` (#2), `U1` (#3), `C2` (#4), `C3` (#5), `C4` (#6), `U2` (#12), `U3` (#7), `U4` (#8), `Q1` (#9), and `Q2` (#10) as `Done`.
- **Files Changed**:
  - `README.md` — production release documentation & full rule catalog synced with `main`.
  - `BOARD.md` — final delivery board sync (`T0`–`Q2` Done).
  - `HANDOFF.md` — appended Q2 release-readiness session log.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .` with `react-hooks/set-state-in-effect: error`, `vitest run`: 10 files / 63 tests passed, `vite build`).
  - Zero-backend static check -> PASS (zero `fetch`/`XHR`/`WebSocket`/`sendBeacon` in `src/`).
  - Doc link & placeholder check -> PASS (all relative markdown links resolve; zero placeholders).
- **Known Gaps / Notes for Next Agent**:
  - All planned v1 tickets (`T0`, `C1`–`C4`, `U1`–`U4`, `Q1`–`Q2`) are verified and complete. Duplicate/superseded open PR `#11` (`rohit/c4-samples-worker`) remains open on GitHub for manual close if desired.
- **Recommended Next Ticket**: Release complete.

### 2026-12-30 — `PR #13` (`RC`) — Fix `/Alt` and `/Lang` PDFHexString Encoding
- **Branch / PR**: `fix/1-alt-lang-encoding` -> PR `#13` (`merging`)
- **Summary**:
  - Encoded `/Alt` and `/Lang` with `PDFHexString.fromText` in `src/core/fixer.ts` so Unicode, parentheses, and backslashes round-trip losslessly.
  - Added regression tests in `tests/core/fixer.test.ts`.
- **Files Changed**:
  - `src/core/fixer.ts` — use `PDFHexString.fromText` for `/Alt` and `/Lang`.
  - `tests/core/fixer.test.ts` — round-trip encoding tests.
  - `HANDOFF.md` — appended PR #13 entry.
- **Verification**:
  - `npm run verify` -> PASS (`tsc -b`, `eslint .`, `vitest run`: 11 files / 64 tests passed, `vite build`).
  - Zero-backend invariant -> PASS.
- **Recommended Next Ticket**: PR `#14`.
