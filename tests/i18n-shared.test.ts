import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { ru } from "@/i18n/ru";
import { sharedTexts } from "@/i18n/shared";

describe("texts of covers and cards", () => {
  it("have no Cyrillic in English", () => {
    const { kinds, allCatalog, noCover, detailsAria } = sharedTexts("en");
    const all = [...Object.values(kinds), allCatalog, noCover, detailsAria("X")].join(" ");
    expect(all).not.toMatch(/[Ѐ-ӿ]/);
  });

  it("are the same ones the dictionaries hold", () => {
    expect(ru.signs.noCover).toBe(sharedTexts("ru").noCover);
    expect(en.record.allCatalog).toBe(sharedTexts("en").allCatalog);
  });
});
