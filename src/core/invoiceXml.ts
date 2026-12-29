export type InvoiceXmlFormat = "UBL-2.1" | "CII" | "unknown";

export interface InvoiceXmlError {
  code: string;
  field: string;
  message: string;
}

export interface InvoiceXmlValidationResult {
  valid: boolean;
  format: InvoiceXmlFormat;
  isDemo: boolean;
  invoiceId: string | null;
  issueDate: string | null;
  currency: string | null;
  supplierName: string | null;
  supplierVat: string | null;
  buyerName: string | null;
  buyerVat: string | null;
  taxExclusiveAmount: number | null;
  taxAmount: number | null;
  taxInclusiveAmount: number | null;
  errors: InvoiceXmlError[];
}

function extractFirstTagText(xml: string, localNames: string[]): string | null {
  for (const name of localNames) {
    const regex = new RegExp(
      `<(?:[a-zA-Z0-9_-]+:)?${name}(?:\\s[^>]*)?>([^<]*)</(?:[a-zA-Z0-9_-]+:)?${name}>`,
      "i",
    );
    const match = xml.match(regex);
    if (match && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }
  return null;
}

function extractSection(xml: string, tagName: string): string | null {
  const regex = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
    "i",
  );
  const match = xml.match(regex);
  return match ? match[1] : null;
}

function parseAmount(raw: string | null): number | null {
  if (!raw) return null;
  const parsed = Number(raw.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function isValidIsoDate(raw: string | null): boolean {
  if (!raw) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return true;
  if (/^\d{8}$/.test(raw)) return true; // CII format 102 YYYYMMDD
  return false;
}

function isValidVatId(raw: string | null): boolean {
  if (!raw) return false;
  return /^[A-Z]{2}[A-Z0-9]{2,15}$/i.test(raw.trim());
}

/**
 * Pure client-side structural & VAT math validator for UBL 2.1 and UN/CEFACT CII
 * e-invoice XML payloads. Runs identically in main thread and Web Worker.
 */
export function validateInvoiceXml(xml: string): InvoiceXmlValidationResult {
  const trimmed = xml.trim();
  const errors: InvoiceXmlError[] = [];

  if (!trimmed || !trimmed.startsWith("<")) {
    return {
      valid: false,
      format: "unknown",
      isDemo: false,
      invoiceId: null,
      issueDate: null,
      currency: null,
      supplierName: null,
      supplierVat: null,
      buyerName: null,
      buyerVat: null,
      taxExclusiveAmount: null,
      taxAmount: null,
      taxInclusiveAmount: null,
      errors: [
        {
          code: "XML-PARSE-001",
          field: "root",
          message: "Input is empty or not a valid XML document.",
        },
      ],
    };
  }

  const isUbl =
    /urn:oasis:names:specification:ubl:schema:xsd:Invoice-2/i.test(trimmed) ||
    /<(?:ubl:)?Invoice[\s>]/i.test(trimmed);
  const isCii =
    /urn:un:unece:uncefact:data:standard:CrossIndustryInvoice/i.test(trimmed) ||
    /<(?:rsm:)?CrossIndustryInvoice[\s>]/i.test(trimmed);

  const format: InvoiceXmlFormat = isUbl ? "UBL-2.1" : isCii ? "CII" : "unknown";
  const isDemo = /\bDEMO\b/i.test(trimmed);

  if (format === "unknown") {
    errors.push({
      code: "INV-FORMAT-001",
      field: "root",
      message: "Unrecognized invoice XML format. Expected UBL 2.1 Invoice or UN/CEFACT CII.",
    });
  }

  let invoiceId: string | null = null;
  let issueDate: string | null = null;
  let currency: string | null = null;
  let supplierName: string | null = null;
  let supplierVat: string | null = null;
  let buyerName: string | null = null;
  let buyerVat: string | null = null;
  let taxExclusiveAmount: number | null = null;
  let taxAmount: number | null = null;
  let taxInclusiveAmount: number | null = null;

  if (format === "UBL-2.1") {
    const headerScope = trimmed
      .replace(/<(?:cac:)?AccountingSupplierParty[\s\S]*$/i, "");
    invoiceId = extractFirstTagText(headerScope, ["ID"]);
    issueDate = extractFirstTagText(headerScope, ["IssueDate"]);
    currency = extractFirstTagText(headerScope, ["DocumentCurrencyCode"]);

    const supplierSec = extractSection(trimmed, "AccountingSupplierParty") ?? "";
    supplierName = extractFirstTagText(supplierSec, ["RegistrationName", "Name"]);
    supplierVat = extractFirstTagText(supplierSec, ["CompanyID"]);

    const buyerSec = extractSection(trimmed, "AccountingCustomerParty") ?? "";
    buyerName = extractFirstTagText(buyerSec, ["RegistrationName", "Name"]);
    buyerVat = extractFirstTagText(buyerSec, ["CompanyID"]);

    const taxTotalSec = extractSection(trimmed, "TaxTotal") ?? "";
    taxAmount = parseAmount(extractFirstTagText(taxTotalSec, ["TaxAmount"]));

    const monetarySec = extractSection(trimmed, "LegalMonetaryTotal") ?? "";
    taxExclusiveAmount = parseAmount(
      extractFirstTagText(monetarySec, ["TaxExclusiveAmount"]),
    );
    taxInclusiveAmount = parseAmount(
      extractFirstTagText(monetarySec, ["TaxInclusiveAmount", "PayableAmount"]),
    );
  } else if (format === "CII") {
    const headerSec = extractSection(trimmed, "ExchangedDocument") ?? "";
    invoiceId = extractFirstTagText(headerSec, ["ID"]);
    issueDate = extractFirstTagText(headerSec, ["DateTimeString"]);

    const tradeSec = extractSection(trimmed, "SupplyChainTradeTransaction") ?? "";
    const settlementSec = extractSection(tradeSec, "ApplicableHeaderTradeSettlement") ?? "";
    currency = extractFirstTagText(settlementSec, ["InvoiceCurrencyCode"]);

    const sellerSec = extractSection(tradeSec, "SellerTradeParty") ?? "";
    supplierName = extractFirstTagText(sellerSec, ["Name"]);
    supplierVat = extractFirstTagText(sellerSec, ["ID"]);

    const buyerSec = extractSection(tradeSec, "BuyerTradeParty") ?? "";
    buyerName = extractFirstTagText(buyerSec, ["Name"]);
    buyerVat = extractFirstTagText(buyerSec, ["ID"]);

    const monetarySec =
      extractSection(settlementSec, "SpecifiedTradeSettlementHeaderMonetarySummation") ??
      "";
    taxExclusiveAmount = parseAmount(
      extractFirstTagText(monetarySec, ["TaxBasisTotalAmount"]),
    );
    taxAmount = parseAmount(extractFirstTagText(monetarySec, ["TaxTotalAmount"]));
    taxInclusiveAmount = parseAmount(
      extractFirstTagText(monetarySec, ["GrandTotalAmount", "DuePayableAmount"]),
    );
  }

  if (!invoiceId) {
    errors.push({
      code: "INV-FIELD-001",
      field: "invoiceId",
      message: "Missing invoice identifier (BT-1).",
    });
  }
  if (!isValidIsoDate(issueDate)) {
    errors.push({
      code: "INV-FIELD-002",
      field: "issueDate",
      message: "Missing or invalid invoice issue date (BT-2).",
    });
  }
  if (!currency || !/^[A-Z]{3}$/.test(currency)) {
    errors.push({
      code: "INV-FIELD-003",
      field: "currency",
      message: "Missing or invalid ISO 4217 currency code (BT-5).",
    });
  }
  if (!supplierName) {
    errors.push({
      code: "INV-FIELD-004",
      field: "supplierName",
      message: "Missing seller/supplier legal name (BT-27).",
    });
  }
  if (!isValidVatId(supplierVat)) {
    errors.push({
      code: "INV-VAT-001",
      field: "supplierVat",
      message: "Missing or invalid seller VAT identifier (BT-31).",
    });
  }
  if (!buyerName) {
    errors.push({
      code: "INV-FIELD-005",
      field: "buyerName",
      message: "Missing buyer legal name (BT-44).",
    });
  }
  if (!isValidVatId(buyerVat)) {
    errors.push({
      code: "INV-VAT-002",
      field: "buyerVat",
      message: "Missing or invalid buyer VAT identifier (BT-48).",
    });
  }

  if (
    taxExclusiveAmount === null ||
    taxAmount === null ||
    taxInclusiveAmount === null
  ) {
    errors.push({
      code: "INV-VAT-003",
      field: "totals",
      message: "Missing required monetary totals (TaxExclusive, TaxAmount, or TaxInclusive).",
    });
  } else {
    const expectedTotal = Number((taxExclusiveAmount + taxAmount).toFixed(2));
    const actualTotal = Number(taxInclusiveAmount.toFixed(2));
    if (Math.abs(expectedTotal - actualTotal) > 0.01) {
      errors.push({
        code: "INV-VAT-004",
        field: "taxInclusiveAmount",
        message: `VAT calculation mismatch: ${taxExclusiveAmount.toFixed(2)} + ${taxAmount.toFixed(2)} = ${expectedTotal.toFixed(2)}, but declared total is ${actualTotal.toFixed(2)}.`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    format,
    isDemo,
    invoiceId,
    issueDate,
    currency,
    supplierName,
    supplierVat,
    buyerName,
    buyerVat,
    taxExclusiveAmount,
    taxAmount,
    taxInclusiveAmount,
    errors,
  };
}
