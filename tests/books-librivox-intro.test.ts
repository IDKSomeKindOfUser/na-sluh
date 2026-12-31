import { describe, expect, it } from "vitest";
import { parseLibrivoxBook } from "../src/books/librivox";
import answer from "./fixtures/librivox-10422.json";

// У части книг LibriVox предисловие идёт главой с номером 0 (проверено на книге 8641).
function withIntro(title: string) {
  const data = structuredClone(answer);
  const sections = data.books[0]?.sections ?? [];
  const first = sections[0];
  if (!first) throw new Error("В фикстуре нет глав");
  sections.unshift({ ...first, section_number: "0", title });
  return data;
}

describe("глава 0 в LibriVox", () => {
  it("предисловие с номером 0 принимается и идёт первым", () => {
    const book = parseLibrivoxBook(withIntro("От издателя"));

    expect(book.chapters[0]).toMatchObject({ number: 0, title: "От издателя" });
    expect(book.chapters[1]?.number).toBe(1);
  });

  it("без русского названия глава 0 называется «Вступление»", () => {
    const book = parseLibrivoxBook(withIntro("Preface"));

    expect(book.chapters[0]?.title).toBe("Вступление");
  });
});
