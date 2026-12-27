import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import type { NormalizedBox } from "./types";

export interface McidContentData {
  bbox: NormalizedBox;
  text: string;
}

export interface PageContentScan {
  hasMcids: boolean;
  orphanTextCount: number;
  orphanTextSample?: string;
}

export interface DocumentMcidIndex {
  byPageAndMcid: Map<string, McidContentData>;
  pageScans: Map<number, PageContentScan>;
}

type Matrix = [number, number, number, number, number, number];

const IDENTITY_MATRIX: Matrix = [1, 0, 0, 1, 0, 0];

function multiplyMatrix(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

function transformPoint(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function decodeContentStream(stream: PDFRawStream): string {
  try {
    const filter = stream.dict.get(PDFName.of("Filter"));
    const bytes = filter ? decodePDFRawStream(stream).decode() : stream.contents;
    return new TextDecoder("latin1").decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(stream.contents);
  }
}

function extractPageContentText(pdfDoc: PDFDocument, pageIndex: number): string {
  const page = pdfDoc.getPage(pageIndex);
  const contentsRaw = page.node.get(PDFName.of("Contents"));
  if (!contentsRaw) return "";

  const resolved = pdfDoc.context.lookup(contentsRaw);
  if (resolved instanceof PDFRawStream) {
    return decodeContentStream(resolved);
  }
  if (resolved instanceof PDFArray) {
    const parts: string[] = [];
    for (let i = 0; i < resolved.size(); i++) {
      const item = pdfDoc.context.lookup(resolved.get(i));
      if (item instanceof PDFRawStream) {
        parts.push(decodeContentStream(item));
      }
    }
    return parts.join("\n");
  }
  return "";
}

type Token =
  | { kind: "word"; value: string }
  | { kind: "name"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "punct"; value: string };

function tokenizeContentStream(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n" || ch === "\f" || ch === "\0") {
      i++;
      continue;
    }

    // Comment
    if (ch === "%") {
      while (i < len && src[i] !== "\n" && src[i] !== "\r") i++;
      continue;
    }

    // Literal string (...)
    if (ch === "(") {
      i++;
      let depth = 1;
      let out = "";
      while (i < len && depth > 0) {
        const c = src[i];
        if (c === "\\") {
          i++;
          if (i < len) {
            const esc = src[i];
            if (esc === "n") out += "\n";
            else if (esc === "r") out += "\r";
            else if (esc === "t") out += "\t";
            else if (esc >= "0" && esc <= "7") {
              let oct = esc;
              for (let k = 0; k < 2 && i + 1 < len && src[i + 1] >= "0" && src[i + 1] <= "7"; k++) {
                i++;
                oct += src[i];
              }
              out += String.fromCharCode(Number.parseInt(oct, 8));
            } else {
              out += esc;
            }
          }
          i++;
        } else if (c === "(") {
          depth++;
          out += c;
          i++;
        } else if (c === ")") {
          depth--;
          if (depth > 0) out += c;
          i++;
        } else {
          out += c;
          i++;
        }
      }
      tokens.push({ kind: "string", value: out });
      continue;
    }

    // Dictionary << >> or Hex string <...>
    if (ch === "<") {
      if (src[i + 1] === "<") {
        tokens.push({ kind: "punct", value: "<<" });
        i += 2;
        continue;
      }
      i++;
      let hex = "";
      while (i < len && src[i] !== ">") {
        if (!/\s/.test(src[i])) hex += src[i];
        i++;
      }
      if (src[i] === ">") i++;
      let decoded = "";
      for (let k = 0; k + 1 < hex.length; k += 2) {
        const code = Number.parseInt(hex.slice(k, k + 2), 16);
        if (Number.isFinite(code) && code >= 32 && code < 127) {
          decoded += String.fromCharCode(code);
        }
      }
      tokens.push({ kind: "string", value: decoded });
      continue;
    }

    if (ch === ">") {
      if (src[i + 1] === ">") {
        tokens.push({ kind: "punct", value: ">>" });
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (ch === "[" || ch === "]") {
      tokens.push({ kind: "punct", value: ch });
      i++;
      continue;
    }

    // Name /...
    if (ch === "/") {
      i++;
      let name = "";
      while (i < len && !/[\s()<>[\]{}/%]/.test(src[i])) {
        name += src[i];
        i++;
      }
      tokens.push({ kind: "name", value: name });
      continue;
    }

    // Number or operator word
    let word = "";
    while (i < len && !/[\s()<>[\]{}/%]/.test(src[i])) {
      word += src[i];
      i++;
    }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ kind: "number", value: Number(word) });
    } else if (word.length > 0) {
      tokens.push({ kind: "word", value: word });
    }
  }

  return tokens;
}

interface MarkedContext {
  tag: string;
  mcid: number | null;
  isArtifact: boolean;
}

interface RawBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  texts: string[];
}

function parseMcidFromDictOperands(operands: Token[]): number | null {
  for (let i = 0; i < operands.length - 1; i++) {
    const tok = operands[i];
    const next = operands[i + 1];
    if (tok.kind === "name" && tok.value === "MCID" && next.kind === "number") {
      return next.value;
    }
  }
  return null;
}

/**
 * Scans all page content streams to map (page, MCID) -> normalized bounding box & text,
 * and detects orphan text operators outside marked-content sequences on MCID-tagged pages.
 */
export function buildDocumentMcidIndex(
  pdfDoc: PDFDocument,
  pageSizes: Map<number, { widthPt: number; heightPt: number }>,
): DocumentMcidIndex {
  const byPageAndMcid = new Map<string, McidContentData>();
  const pageScans = new Map<number, PageContentScan>();

  const pageCount = pdfDoc.getPageCount();
  for (let pageIdx = 0; pageIdx < pageCount; pageIdx++) {
    const pageNum = pageIdx + 1;
    const size = pageSizes.get(pageNum) ?? { widthPt: 595.28, heightPt: 841.89 };
    const content = extractPageContentText(pdfDoc, pageIdx);
    if (!content) {
      pageScans.set(pageNum, { hasMcids: false, orphanTextCount: 0 });
      continue;
    }

    const tokens = tokenizeContentStream(content);
    const operands: Token[] = [];
    const ctmStack: Matrix[] = [];
    let ctm: Matrix = [...IDENTITY_MATRIX];
    let tm: Matrix = [...IDENTITY_MATRIX];
    let tlm: Matrix = [...IDENTITY_MATRIX];
    let fontSize = 12;
    let inText = false;

    const mcStack: MarkedContext[] = [];
    const mcidBoxes = new Map<number, RawBox>();
    let hasMcids = false;
    let orphanTextCount = 0;
    let orphanTextSample: string | undefined;

    const addRectToActiveMcid = (x0: number, y0: number, x1: number, y1: number, text?: string) => {
      const active = [...mcStack].reverse().find((m) => m.mcid !== null && !m.isArtifact);
      if (!active || active.mcid === null) return;

      const existing = mcidBoxes.get(active.mcid) ?? {
        minX: Number.POSITIVE_INFINITY,
        minY: Number.POSITIVE_INFINITY,
        maxX: Number.NEGATIVE_INFINITY,
        maxY: Number.NEGATIVE_INFINITY,
        texts: [],
      };
      existing.minX = Math.min(existing.minX, x0, x1);
      existing.minY = Math.min(existing.minY, y0, y1);
      existing.maxX = Math.max(existing.maxX, x0, x1);
      existing.maxY = Math.max(existing.maxY, y0, y1);
      if (text && text.trim().length > 0) {
        existing.texts.push(text);
      }
      mcidBoxes.set(active.mcid, existing);
    };

    const recordTextOp = (text: string) => {
      const activeArtifact = mcStack.some((m) => m.isArtifact);
      const activeMcid = [...mcStack].reverse().find((m) => m.mcid !== null);

      const combined = multiplyMatrix(tm, ctm);
      const [x0, y0] = transformPoint(combined, 0, -fontSize * 0.2);
      const estWidth = Math.max(fontSize * 0.6, text.length * fontSize * 0.48);
      const [x1, y1] = transformPoint(combined, estWidth, fontSize * 0.9);

      if (activeMcid && !activeArtifact) {
        addRectToActiveMcid(x0, y0, x1, y1, text);
      } else if (mcStack.length === 0 && text.trim().length > 0) {
        orphanTextCount++;
        if (!orphanTextSample) {
          orphanTextSample = text.trim().slice(0, 48);
        }
      }

      // Advance text matrix horizontally
      tm = multiplyMatrix([1, 0, 0, 1, estWidth, 0], tm);
    };

    const extractStringsFromOperands = (): string => {
      return operands
        .filter((t): t is { kind: "string"; value: string } => t.kind === "string")
        .map((t) => t.value)
        .join("");
    };

    for (const tok of tokens) {
      if (tok.kind !== "word") {
        operands.push(tok);
        continue;
      }

      const op = tok.value;
      switch (op) {
        case "q":
          ctmStack.push([...ctm]);
          break;
        case "Q":
          ctm = ctmStack.pop() ?? [...IDENTITY_MATRIX];
          break;
        case "cm": {
          const nums = operands.slice(-6);
          if (nums.length === 6 && nums.every((n) => n.kind === "number")) {
            const m: Matrix = [
              nums[0].value,
              nums[1].value,
              nums[2].value,
              nums[3].value,
              nums[4].value,
              nums[5].value,
            ];
            ctm = multiplyMatrix(m, ctm);
          }
          break;
        }
        case "BT":
          inText = true;
          tm = [...IDENTITY_MATRIX];
          tlm = [...IDENTITY_MATRIX];
          break;
        case "ET":
          inText = false;
          break;
        case "Tf": {
          const last = operands[operands.length - 1];
          if (last?.kind === "number" && last.value > 0) {
            fontSize = last.value;
          }
          break;
        }
        case "Tm": {
          const nums = operands.slice(-6);
          if (nums.length === 6 && nums.every((n) => n.kind === "number")) {
            tm = [
              nums[0].value,
              nums[1].value,
              nums[2].value,
              nums[3].value,
              nums[4].value,
              nums[5].value,
            ];
            tlm = [...tm];
          }
          break;
        }
        case "Td":
        case "TD": {
          const nums = operands.slice(-2);
          if (nums.length === 2 && nums.every((n) => n.kind === "number")) {
            tlm = multiplyMatrix([1, 0, 0, 1, nums[0].value, nums[1].value], tlm);
            tm = [...tlm];
          }
          break;
        }
        case "T*":
          tlm = multiplyMatrix([1, 0, 0, 1, 0, -fontSize * 1.2], tlm);
          tm = [...tlm];
          break;
        case "Tj":
        case "'":
        case '"':
        case "TJ": {
          if (inText) {
            const txt = extractStringsFromOperands();
            if (txt.length > 0) {
              recordTextOp(txt);
            }
          }
          break;
        }
        case "re": {
          const nums = operands.slice(-4);
          if (nums.length === 4 && nums.every((n) => n.kind === "number")) {
            const [rx, ry, rw, rh] = nums.map((n) => n.value);
            const [x0, y0] = transformPoint(ctm, rx, ry);
            const [x1, y1] = transformPoint(ctm, rx + rw, ry + rh);
            addRectToActiveMcid(x0, y0, x1, y1);
          }
          break;
        }
        case "Do": {
          const [x0, y0] = transformPoint(ctm, 0, 0);
          const [x1, y1] = transformPoint(ctm, 1, 1);
          addRectToActiveMcid(x0, y0, x1, y1);
          break;
        }
        case "BDC": {
          const tagTok = operands.find((t) => t.kind === "name");
          const tag = tagTok?.kind === "name" ? tagTok.value : "";
          const mcid = parseMcidFromDictOperands(operands);
          if (mcid !== null) hasMcids = true;
          mcStack.push({ tag, mcid, isArtifact: tag === "Artifact" });
          break;
        }
        case "BMC": {
          const tagTok = operands[operands.length - 1];
          const tag = tagTok?.kind === "name" ? tagTok.value : "";
          mcStack.push({ tag, mcid: null, isArtifact: tag === "Artifact" });
          break;
        }
        case "EMC": {
          mcStack.pop();
          break;
        }
        default:
          break;
      }

      operands.length = 0;
    }

    for (const [mcid, raw] of mcidBoxes.entries()) {
      if (!Number.isFinite(raw.minX) || !Number.isFinite(raw.maxX)) continue;
      const bbox: NormalizedBox = {
        page: pageNum,
        x: Math.max(0, Math.min(1, raw.minX / size.widthPt)),
        y: Math.max(0, Math.min(1, (size.heightPt - raw.maxY) / size.heightPt)),
        w: Math.max(0.01, Math.min(1, (raw.maxX - raw.minX) / size.widthPt)),
        h: Math.max(0.01, Math.min(1, (raw.maxY - raw.minY) / size.heightPt)),
      };
      byPageAndMcid.set(`${pageNum}:${mcid}`, {
        bbox,
        text: raw.texts.join(" ").replace(/\s+/g, " ").trim(),
      });
    }

    pageScans.set(pageNum, {
      hasMcids,
      orphanTextCount: hasMcids ? orphanTextCount : 0,
      orphanTextSample: hasMcids ? orphanTextSample : undefined,
    });
  }

  return { byPageAndMcid, pageScans };
}

/**
 * Helper to resolve /TH /Scope attribute on a structure element dictionary.
 */
export function readTableHeaderScope(pdfDoc: PDFDocument, dict: PDFDict): string | null {
  const attrObj = dict.get(PDFName.of("A"));
  if (!attrObj) return null;
  const resolved = pdfDoc.context.lookup(attrObj);

  const readScopeFromDict = (d: PDFDict): string | null => {
    const scope = d.get(PDFName.of("Scope"));
    if (scope instanceof PDFName) {
      return scope.decodeText().replace(/^\//, "");
    }
    return null;
  };

  if (resolved instanceof PDFDict) {
    return readScopeFromDict(resolved);
  }
  if (resolved instanceof PDFArray) {
    for (let i = 0; i < resolved.size(); i++) {
      const item = pdfDoc.context.lookup(resolved.get(i));
      if (item instanceof PDFDict) {
        const found = readScopeFromDict(item);
        if (found) return found;
      }
    }
  }
  return null;
}

/**
 * Merges an array of normalized bounding boxes on the same page.
 */
export function mergeNormalizedBoxes(boxes: NormalizedBox[]): NormalizedBox | undefined {
  if (boxes.length === 0) return undefined;
  const page = boxes[0].page;
  const samePage = boxes.filter((b) => b.page === page);
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const b of samePage) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }

  return {
    page,
    x: minX,
    y: minY,
    w: Math.max(0.01, maxX - minX),
    h: Math.max(0.01, maxY - minY),
  };
}

/**
 * Reads integer MCIDs or /MCR dictionaries from a StructElem /K entry.
 */
export function extractDirectMcidRefs(
  pdfDoc: PDFDocument,
  structDict: PDFDict,
  defaultPage: number,
  refToPage: Map<string, number>,
): Array<{ page: number; mcid: number }> {
  const results: Array<{ page: number; mcid: number }> = [];
  const kRaw = structDict.get(PDFName.of("K"));
  if (!kRaw) return results;

  const inspectItem = (item: unknown) => {
    const resolved = pdfDoc.context.lookup(item as never);
    if (resolved instanceof PDFNumber) {
      results.push({ page: defaultPage, mcid: resolved.asNumber() });
    } else if (resolved instanceof PDFDict) {
      const typeObj = resolved.get(PDFName.of("Type"));
      const typeName = typeObj instanceof PDFName ? typeObj.decodeText().replace(/^\//, "") : "";
      if (typeName === "MCR") {
        const mcidObj = resolved.get(PDFName.of("MCID"));
        if (mcidObj instanceof PDFNumber) {
          const pgObj = resolved.get(PDFName.of("Pg"));
          const pgKey = pgObj ? pgObj.toString() : "";
          const page = (pgKey && refToPage.get(pgKey)) || defaultPage;
          results.push({ page, mcid: mcidObj.asNumber() });
        }
      }
    }
  };

  const kObj = pdfDoc.context.lookup(kRaw);
  if (kObj instanceof PDFArray) {
    for (let i = 0; i < kObj.size(); i++) {
      inspectItem(kObj.get(i));
    }
  } else {
    inspectItem(kRaw);
  }

  return results;
}
