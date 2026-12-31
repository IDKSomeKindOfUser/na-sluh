import { describe, expect, it } from "vitest";
import { privacyTexts } from "@/i18n/privacy";

describe("privacy page texts", () => {
  it("exist in both languages, without Cyrillic in English", () => {
    expect(privacyTexts("ru").title).toBe("Конфиденциальность — На слух");
    expect(privacyTexts("en").title).toBe("Privacy — Na Sluh");
    expect(JSON.stringify(privacyTexts("en"))).not.toMatch(/[Ѐ-ӿ]/);
    expect(privacyTexts("ru").languageCookie).toContain("cookie lang");
  });
});
