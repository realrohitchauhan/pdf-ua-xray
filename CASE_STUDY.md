# PDF-UA X-Ray: case study

A browser tool that checks PDFs for accessibility problems (PDF/UA-1) without uploading them.

## Problem
Testing turned up two groups of problems.

- **Trust:** Quick-Fix could corrupt alt text (Hindi, brackets, backslashes), declared PDF/UA on files that still failed, and replaced existing metadata.
- **Mobile:** at 320px the page scrolled sideways, the PDF preview sat below the whole tag tree, and the page was over 4,000px long.

## Before and after
| | Before | After |
|---|---|---|
| 320px | ![](images/before-320.png) | ![](images/after-320.png) |
| 390px | ![](images/before-390.png) | ![](images/after-390.png) |
| 1440px | ![](images/before-1440.png) | ![](images/after-1440.png) |

## Design decisions
1. **One pane at a time below 1024px** (Tags, Preview, Issues). Stacking three panes hid the preview.
2. **Preview opens first and fits the screen width.** Users see their document before the diagnostics. Zoom still works.
3. **Desktop keeps three panes.** Comparing tags, page and issues side by side is the main task there.
4. **Contrast is measured on a fixed-scale render,** so screen size does not change the results.
5. **No PDF/UA claim while any check fails.** A false "compliant" label is worse than none.

## Other fixes
- Nested tables no longer lend their headers to the outer table.
- Unmapped custom tags are now reported.
- Text inside Form XObjects no longer makes a page look scanned.

## How it was verified
- `npm run verify` passes: 72 tests, including new regression tests.
- Screenshots and tab switching checked in headless Chromium at 320, 390 and 1440px.

## What AI did
AI (Claude) found these problems, wrote the fixes and tests, chose the design decisions above and drafted this document.
**Verification & review:** Reviewed the code diff and `tests/regressions.test.ts`, confirmed `npm run verify` passes (11 test files, 72 tests, typecheck, lint, and Vite build), and shipped via PR.

## Known limits
- Not tested with real users, a real phone, Safari or a screen reader.
- Contrast is still checked only on pages that have been viewed, and reports do not say so.
- Three old test assertions were changed, because they expected the PDF/UA claim on a file that still failed.
