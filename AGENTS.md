# AGENTS — Engineering Conventions & Multi-Agent Rules

This file defines mandatory rules for every agent and contributor working in `realrohitchauhan/pdf-ua-xray`.

---

## 1. Repository & Hard Guardrails

- **Target repository only**: Verify `pwd` and `git remote -v` point to `realrohitchauhan/pdf-ua-xray` before making changes.
- **Zero-backend invariant**:
  - 100% client-side execution in the user's browser.
  - **Never** add backend servers, API endpoints, file upload handlers, analytics/telemetry SDKs, external font CDNs, or runtime `fetch` / `XMLHttpRequest` / `WebSocket` / `navigator.sendBeacon` calls.
  - Fonts (`@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`) and the PDF.js worker (`pdfjs-dist/build/pdf.worker.min.mjs?url`) must stay bundled locally.
- **No marketing chrome**:
  - `/` opens directly into the 3-pane preflight workbench. Never add landing-page heroes, pricing tables, testimonials, or newsletter/signup forms.
- **Finite non-interactive commands only**:
  - Verification commands must terminate cleanly without interactive prompts or watch loops:
    - `npm run verify` (`typecheck && lint && test && build`)
    - `npm run typecheck` (`tsc -b`)
    - `npm run lint` (`eslint .`)
    - `npm test` (`vitest run`)
    - `npm run build` (`tsc -b && vite build`)

---

## 2. Coding Conventions

- **Language & Strictness**:
  - TypeScript strict mode (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`).
  - TypeScript project references cover `src/` (`tsconfig.app.json`), Vite/Vitest configs (`tsconfig.node.json`), and `tests/` (`tsconfig.test.json`).
  - Use the `@/*` path alias inside `src/`; use relative imports inside `tests/`.
- **Core vs UI Separation**:
  - `src/core/` holds pure client-side PDF inspection, contrast calculation, metadata patching, report formatting, i18n strings, and sample PDF builders. Keep `src/core/` completely free of React/JSX imports so it runs fast in Vitest (`environment: "node"`).
  - `src/ui/` and `src/components/ui/` hold React workbench panels and Radix/Tailwind primitives.
- **Rule Message Format**:
  - Every `AuditIssue` must format `message` via `formatRuleMessage(ruleId, whatFailed, expected, fix)` in `src/core/types.ts`:
    `[Rule ID] — What failed. Expected: X. Fix: Y.`
- **Defensive Error Handling**:
  - Malformed, encrypted, or scanned PDFs must produce structured `AuditReport` states or clean inline error panels — never uncaught runtime exceptions.
  - Never mutate or send user PDF bytes off-device; when transferring bytes to workers (`pdfjs-dist` or Web Workers), avoid unnecessary persistent buffer duplication.
- **Documentation Integrity**:
  - Preserve unrelated existing comments/docstrings. Update `BOARD.md` and `HANDOFF.md` when completing any ticket.

---

## 3. UI Craft Rules (Industrial Print-Preflight Workbench)

- **Light Mode Default**:
  - `:root { color-scheme: light; }`. No dark mode toggle unless explicitly added to `SPEC.md`.
  - Proofing desk background `#F1F5F9`; flat crisp `#FFFFFF` work surfaces; subtle `#F8FAFC` headers; `1px` `#CBD5E1` / `#E2E8F0` hairline borders; no neon glows, gradients, or heavy drop shadows.
- **Typography**:
  - UI & prose: `"IBM Plex Sans"` (`@fontsource/ibm-plex-sans`).
  - Rule IDs, page coordinates, dimensions, numeric counts, and tag names: `"IBM Plex Mono"` (`@fontsource/ibm-plex-mono`) with `.tabular-nums`.
- **Color Palette & Accent Rule**:
  - Primary ink: `#0F172A` · Secondary slate: `#334155` · Muted slate: `#475569` / `#64748B`.
  - **Target Primary Accent**: `#0F766E` (deep engineering teal; hover `#115E59`; soft active surface `#F0FDFA`; border `#99F6E4`).
  - Semantic statuses: Pass `#059669` / `#ECFDF5`, Warn `#D97706` / `#FFFBEB`, Fail `#DC2626` / `#FEF2F2`.
  - *Migration note*: The initial `main` MVP used `#1D4ED8` cobalt. Aligning existing components to `#0F766E` is assigned to Ticket `U1` in `BOARD.md`. All **new** UI work must use `#0F766E` (or semantic tokens mapped to `#0F766E`).
- **Workbench Accessibility**:
  - Interactive tree items, tabs, overlays, and form controls must have explicit `<label>` or `aria-label` attributes, keyboard reachability, visible focus rings, and WCAG 2.2 AA contrast.

---

## 4. Two-Agent Workflow & Branch Ownership Rules

Two accounts collaborate asynchronously on this repository:
- **Account 1 (`RC`)**
- **Account 2 (`DR`)**

### Branch & PR Rules

1. **Never push directly to `main`**. Always pull latest `main` first and create a ticket-scoped branch:
   - Pattern: `<agent>/<ticket>-<short-slug>` (for example: `dr/t0-bootstrap`, `rc/c1-edge-cases`, `dr/u1-teal-tokens`).
2. **One ticket per PR** whenever possible; keep diffs tight and reviewable.
3. **CI Gate**: Every PR must pass `.github/workflows/ci.yml` (`npm run verify`) before merge.

### File & Ticket Ownership Boundaries

- **Check before claiming**: Before starting work, inspect `BOARD.md`, `HANDOFF.md`, and `gh pr list --state open` to avoid colliding on the same ticket or modifying the same files simultaneously.
- **Core Engine Tickets (`C1`–`C4`)**:
  - Primary paths: `src/core/*`, `tests/core/*`.
  - Avoid modifying `src/ui/*` or `src/App.tsx` unless wiring an explicitly required core signature change (document any `src/core/types.ts` contract updates in `HANDOFF.md`).
- **Workbench UI Tickets (`U1`–`U4`)**:
  - Primary paths: `src/App.tsx`, `src/index.css`, `src/components/ui/*`, `src/ui/*`, `src/core/i18n.ts`.
  - Avoid changing rule evaluation semantics inside `src/core/auditor.ts` or `src/core/fixer.ts` unless scoped by a core ticket.
- **QA & Docs (`Q1`–`Q2`)**:
  - Primary paths: `tests/**`, `README.md`, `SPEC.md`, `BOARD.md`, `HANDOFF.md`.
- **Mandatory Handoff**:
  - Before concluding a session on any ticket, update the ticket status in `BOARD.md` and append a handoff entry in `HANDOFF.md` with branch, PR link, verification output, and recommended next ticket.
