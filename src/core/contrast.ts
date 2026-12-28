import { formatRuleMessage, type AuditIssue, type NormalizedBox } from "./types";

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface CanvasTextItem {
  str: string;
  /** PDF text transform [a, b, c, d, tx, ty] in PDF user space (bottom-left origin). */
  transform: number[];
  width: number;
  height: number;
  fontName?: string;
}

function srgbChannelToLinear(channel: number): number {
  const c = Math.max(0, Math.min(255, channel)) / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(rgb: RgbColor): number {
  const r = srgbChannelToLinear(rgb.r);
  const g = srgbChannelToLinear(rgb.g);
  const b = srgbChannelToLinear(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fg: RgbColor, bg: RgbColor): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function rgbToHex(rgb: RgbColor): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`.toUpperCase();
}

export function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const intVal = Number.parseInt(full, 16);
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  };
}

/**
 * WCAG 2.2 AA SC 1.4.3 thresholds:
 * - Normal text: 4.5:1
 * - Large text (>= 18pt regular, or >= 14pt bold): 3.0:1
 */
export function evaluateWcagContrast(
  fg: RgbColor,
  bg: RgbColor,
  fontSizePt: number,
  isBold = false,
): { ratio: number; required: number; isLargeText: boolean; passes: boolean } {
  const isLargeText = fontSizePt >= 18 || (isBold && fontSizePt >= 14);
  const required = isLargeText ? 3.0 : 4.5;
  const ratio = Number(contrastRatio(fg, bg).toFixed(2));
  return {
    ratio,
    required,
    isLargeText,
    passes: ratio >= required,
  };
}

function getPixel(
  data: Uint8ClampedArray,
  canvasWidth: number,
  x: number,
  y: number,
): RgbColor {
  const idx = (y * canvasWidth + x) * 4;
  return {
    r: data[idx] ?? 255,
    g: data[idx + 1] ?? 255,
    b: data[idx + 2] ?? 255,
  };
}

function colorDistance(a: RgbColor, b: RgbColor): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function medianColor(samples: RgbColor[]): RgbColor {
  if (samples.length === 0) return { r: 255, g: 255, b: 255 };
  const rs = samples.map((c) => c.r).sort((a, b) => a - b);
  const gs = samples.map((c) => c.g).sort((a, b) => a - b);
  const bs = samples.map((c) => c.b).sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  return {
    r: rs[mid] ?? 255,
    g: gs[mid] ?? 255,
    b: bs[mid] ?? 255,
  };
}

const COMPLEX_BG_VARIANCE_THRESHOLD = 25;

function computeBackgroundVariance(samples: RgbColor[], medianBg: RgbColor): number {
  if (samples.length === 0) return 0;
  let total = 0;
  for (const s of samples) {
    total += colorDistance(s, medianBg);
  }
  return Number((total / samples.length).toFixed(1));
}

export interface MultiPageContrastInput {
  pageNumber: number;
  pageWidthPt: number;
  pageHeightPt: number;
  textItems: CanvasTextItem[];
  getPixelBuffer: () => Promise<{
    data: Uint8ClampedArray;
    width: number;
    height: number;
  } | null>;
}

export interface MultiPageContrastResult {
  issues: AuditIssue[];
  pagesChecked: number;
  lowConfidenceCount: number;
}

/**
 * Samples an RGBA pixel buffer directly (usable in both browser canvas and headless tests)
 * to evaluate WCAG 2.2 AA contrast and detect high-variance raster/gradient backgrounds.
 */
export function samplePixelBufferContrast(
  imageData: Uint8ClampedArray,
  cw: number,
  ch: number,
  textItems: CanvasTextItem[],
  pageWidthPt: number,
  pageHeightPt: number,
  pageNumber: number,
): AuditIssue[] {
  if (cw === 0 || ch === 0 || pageWidthPt <= 0 || pageHeightPt <= 0) return [];

  const scaleX = cw / pageWidthPt;
  const scaleY = ch / pageHeightPt;

  const issues: AuditIssue[] = [];
  const seenBands = new Set<string>();

  for (const item of textItems) {
    const trimmed = item.str.trim();
    if (trimmed.length < 3 || item.width <= 0) continue;

    const a = item.transform[0] ?? 10;
    const b = item.transform[1] ?? 0;
    const c = item.transform[2] ?? 0;
    const d = item.transform[3] ?? 10;
    const tx = item.transform[4] ?? 0;
    const ty = item.transform[5] ?? 0;

    const fontSizePt = Math.max(
      Math.hypot(a, b),
      Math.hypot(c, d),
      item.height || 0,
      6,
    );

    // PDF origin is bottom-left; canvas origin is top-left.
    const boxLeftPt = tx;
    const boxBottomPt = ty;
    const boxTopPt = boxBottomPt + Math.max(fontSizePt, item.height || 0);
    const boxRightPt = boxLeftPt + item.width;

    const x0 = Math.max(0, Math.floor(boxLeftPt * scaleX));
    const x1 = Math.min(cw - 1, Math.ceil(boxRightPt * scaleX));
    const y0 = Math.max(0, Math.floor((pageHeightPt - boxTopPt) * scaleY));
    const y1 = Math.min(ch - 1, Math.ceil((pageHeightPt - boxBottomPt) * scaleY));

    if (x1 - x0 < 6 || y1 - y0 < 4) continue;

    // Sample perimeter ring for background color estimate.
    const bgSamples: RgbColor[] = [];
    const pad = 2;
    const px0 = Math.max(0, x0 - pad);
    const px1 = Math.min(cw - 1, x1 + pad);
    const py0 = Math.max(0, y0 - pad);
    const py1 = Math.min(ch - 1, y1 + pad);
    const stepX = Math.max(1, Math.floor((px1 - px0) / 16));
    for (let x = px0; x <= px1; x += stepX) {
      bgSamples.push(getPixel(imageData, cw, x, py0));
      bgSamples.push(getPixel(imageData, cw, x, py1));
    }
    const bg = medianColor(bgSamples);
    const bgVariance = computeBackgroundVariance(bgSamples, bg);
    const isComplexBg = bgVariance > COMPLEX_BG_VARIANCE_THRESHOLD;

    // Inside the glyph box, collect the pixels furthest from the background.
    const innerSamples: Array<{ rgb: RgbColor; dist: number }> = [];
    const dx = Math.max(1, Math.floor((x1 - x0) / 48));
    const dy = Math.max(1, Math.floor((y1 - y0) / 18));
    for (let y = y0; y <= y1; y += dy) {
      for (let x = x0; x <= x1; x += dx) {
        const rgb = getPixel(imageData, cw, x, y);
        const dist = colorDistance(rgb, bg);
        if (dist > 14) {
          innerSamples.push({ rgb, dist });
        }
      }
    }

    if (innerSamples.length < 4) continue;

    // Take the top 15% highest-contrast stroke pixels to avoid anti-aliased edge dilution.
    innerSamples.sort((u, v) => v.dist - u.dist);
    const strokeCount = Math.max(3, Math.ceil(innerSamples.length * 0.15));
    const strokeRgb = medianColor(
      innerSamples.slice(0, strokeCount).map((s) => s.rgb),
    );

    const fontLower = (item.fontName ?? "").toLowerCase();
    const isBold = fontLower.includes("bold") || fontLower.includes("black");
    const evalResult = evaluateWcagContrast(strokeRgb, bg, fontSizePt, isBold);

    const isBorderlineComplex =
      evalResult.passes && isComplexBg && evalResult.ratio < evalResult.required + 1.5;

    if (!evalResult.passes || isBorderlineComplex) {
      // Avoid spamming duplicate findings on the same horizontal band.
      const bandKey = `${pageNumber}-${Math.round(y0 / 12)}-${rgbToHex(strokeRgb)}`;
      if (seenBands.has(bandKey)) continue;
      seenBands.add(bandKey);

      const fgHex = rgbToHex(strokeRgb);
      const bgHex = rgbToHex(bg);
      const sample = trimmed.slice(0, 48);
      const bbox: NormalizedBox = {
        page: pageNumber,
        x: Math.max(0, x0 / cw),
        y: Math.max(0, y0 / ch),
        w: Math.min(1, (x1 - x0) / cw),
        h: Math.min(1, (y1 - y0) / ch),
      };

      const ruleId = "WCAG-CONT-001";
      const confidence: "high" | "low" = isComplexBg ? "low" : "high";
      const advisory = isComplexBg
        ? "Text sits over a high-variance raster or gradient background; verify contrast manually."
        : undefined;

      const whatFailed = !evalResult.passes
        ? `Low text contrast (${evalResult.ratio}:1) on page ${pageNumber} for "${sample}" (${fgHex} on ${bgHex})${isComplexBg ? " [low confidence: complex background]" : ""}`
        : `Borderline text contrast (${evalResult.ratio}:1) over complex raster/gradient background on page ${pageNumber} for "${sample}"`;
      const expected = `${evalResult.required}:1 minimum for ${evalResult.isLargeText ? "large" : "normal"} text (~${fontSizePt.toFixed(1)} pt)`;
      const fix = !evalResult.passes
        ? "Darken the foreground text color or increase background contrast in the source document"
        : "Verify text legibility manually across the full gradient/image backdrop or add a solid scrim";

      issues.push({
        id: `contrast-p${pageNumber}-${issues.length + 1}`,
        ruleId,
        standard: "WCAG 2.2 AA",
        clause: "WCAG 2.2 SC 1.4.3",
        severity: evalResult.passes ? "warn" : "fail",
        category: "contrast",
        whatFailed,
        expected,
        fix,
        message: formatRuleMessage(ruleId, whatFailed, expected, fix),
        page: pageNumber,
        bbox,
        fixable: false,
        contrast: {
          ratio: evalResult.ratio,
          required: evalResult.required,
          fgHex,
          bgHex,
          fontSizePt: Number(fontSizePt.toFixed(1)),
          isLargeText: evalResult.isLargeText,
          sampleText: sample,
          confidence,
          advisory,
          bgVariance,
        },
      });
    }
  }

  return issues;
}

/**
 * Samples actual rendered canvas pixels inside each PDF.js text item bounding box
 * to estimate foreground/background luminance contrast against WCAG 2.2 AA.
 */
export function sampleCanvasContrast(
  canvas: HTMLCanvasElement,
  textItems: CanvasTextItem[],
  pageWidthPt: number,
  pageHeightPt: number,
  pageNumber: number,
): AuditIssue[] {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return [];

  const { width: cw, height: ch } = canvas;
  const imageData = ctx.getImageData(0, 0, cw, ch).data;

  return samplePixelBufferContrast(
    imageData,
    cw,
    ch,
    textItems,
    pageWidthPt,
    pageHeightPt,
    pageNumber,
  );
}

/**
 * Runs contrast sampling sequentially across multiple rendered pages without retaining
 * all page pixel buffers in memory concurrently.
 */
export async function sampleMultiPageContrast(
  pages: MultiPageContrastInput[],
): Promise<MultiPageContrastResult> {
  const issues: AuditIssue[] = [];
  let pagesChecked = 0;
  let lowConfidenceCount = 0;

  for (const page of pages) {
    const buffer = await page.getPixelBuffer();
    if (!buffer) continue;
    pagesChecked++;
    const pageIssues = samplePixelBufferContrast(
      buffer.data,
      buffer.width,
      buffer.height,
      page.textItems,
      page.pageWidthPt,
      page.pageHeightPt,
      page.pageNumber,
    );
    for (const issue of pageIssues) {
      if (issue.contrast?.confidence === "low") {
        lowConfidenceCount++;
      }
      issues.push(issue);
    }
  }

  return { issues, pagesChecked, lowConfidenceCount };
}
