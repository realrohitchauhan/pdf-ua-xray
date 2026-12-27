import { describe, expect, it } from "vitest";
import { formatRuleMessage } from "../../src/core/types";

describe("core/types formatRuleMessage", () => {
  it("formats canonical [Rule ID] — What failed. Expected: X. Fix: Y. messages", () => {
    const msg = formatRuleMessage(
      "PDFUA-LANG-001",
      "Document catalog is missing /Lang.",
      "  A valid BCP-47 language tag.. ",
      "Set /Lang in Quick-Fix.  ",
    );

    expect(msg).toBe(
      "[PDFUA-LANG-001] — Document catalog is missing /Lang. Expected: A valid BCP-47 language tag. Fix: Set /Lang in Quick-Fix.",
    );
  });
});
