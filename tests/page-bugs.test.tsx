import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookListen } from "@/components/book-listen";
import { FreshEpisodes } from "@/components/fresh-episodes";
import { VideoListen } from "@/components/video-listen";
import { type Lang, localPath } from "@/i18n/lang";
import { privacyTexts } from "@/i18n/privacy";
import { texts } from "@/i18n/texts";
import { languageAlternates, ogImage, ogLocale } from "@/site";
import { NotFoundView } from "@/views/not-found";
import { privacyMetadata } from "@/views/privacy";
import { savedMetadata } from "@/views/saved";

const mocks = vi.hoisted(() => ({
  dbError: null as Error | null,
  episodes: [] as unknown[],
  book: null as unknown,
  recording: null as unknown,
  pathname: "/",
}));

vi.mock("@/db/client", () => ({
  sharedDatabase: async () => {
    if (mocks.dbError !== null) throw mocks.dbError;
    return {};
  },
}));

vi.mock("@/podcasts/queries", () => ({
  latestEpisodes: async () => mocks.episodes,
}));

vi.mock("@/books/librivox-queries", () => ({
  librivoxChapters: async () => mocks.book,
}));

vi.mock("@/books/youtube-queries", () => ({
  youtubeRecording: async () => mocks.recording,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  mocks.dbError = null;
  mocks.episodes = [];
  mocks.book = null;
  mocks.recording = null;
  mocks.pathname = "/";
});

afterEach(() => {
  vi.restoreAllMocks();
});

const RECORD_PROPS = {
  slug: "record",
  show: "Show",
  cover: null,
  color: "#086775",
  lang: "ru" as const,
};

describe("record page sections on a database failure", () => {
  it("let the database error out instead of drawing an empty section", async () => {
    const failure = new Error("база недоступна");
    mocks.dbError = failure;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(FreshEpisodes(RECORD_PROPS)).rejects.toThrow("база недоступна");
    await expect(BookListen(RECORD_PROPS)).rejects.toThrow("база недоступна");
    await expect(
      VideoListen({ ...RECORD_PROPS, title: "Title", author: "Author" }),
    ).rejects.toThrow("база недоступна");

    expect(log).toHaveBeenCalledWith(
      "Не удалось загрузить свежие выпуски подкаста record",
      failure,
    );
    expect(log).toHaveBeenCalledWith("Не удалось загрузить главы LibriVox record", failure);
    expect(log).toHaveBeenCalledWith("Не удалось загрузить запись YouTube record", failure);
  });

  it("still render nothing when the record really has no episodes, chapters or video", async () => {
    mocks.episodes = [];
    mocks.book = { chapters: [], narrator: null };
    mocks.recording = null;

    await expect(FreshEpisodes(RECORD_PROPS)).resolves.toBeNull();
    await expect(BookListen(RECORD_PROPS)).resolves.toBeNull();
    await expect(
      VideoListen({ ...RECORD_PROPS, title: "Title", author: "Author" }),
    ).resolves.toBeNull();
  });
});

describe("link previews of /privacy and /saved", () => {
  for (const lang of ["ru", "en"] as Lang[]) {
    it(`privacy in ${lang} carries its own title, text, address and image`, () => {
      const page = privacyTexts(lang);
      const url = localPath(lang, "/privacy");
      const image = ogImage(lang);
      const metadata = privacyMetadata(lang);

      expect(metadata.title).toBe(page.title);
      expect(metadata.description).toBe(page.description);
      expect(metadata.alternates?.canonical).toBe(languageAlternates(lang, "/privacy").canonical);
      expect(metadata.openGraph).toEqual({
        type: "website",
        locale: ogLocale(lang),
        siteName: texts(lang).site.name,
        title: page.title,
        description: page.description,
        url,
        images: [image],
      });
      expect(metadata.twitter).toEqual({
        card: "summary_large_image",
        title: page.title,
        description: page.description,
        images: [image],
      });
    });

    it(`saved in ${lang} carries its own description and preview tags`, () => {
      const saved = texts(lang).saved;
      const url = localPath(lang, "/saved");
      const image = ogImage(lang);
      const metadata = savedMetadata(lang);

      expect(saved.description.length).toBeGreaterThan(10);
      expect(metadata.title).toBe(saved.title);
      expect(metadata.description).toBe(saved.description);
      expect(metadata.alternates?.canonical).toBe(languageAlternates(lang, "/saved").canonical);
      expect(metadata.openGraph).toEqual({
        type: "website",
        locale: ogLocale(lang),
        siteName: texts(lang).site.name,
        title: saved.title,
        description: saved.description,
        url,
        images: [image],
      });
      expect(metadata.twitter).toEqual({
        card: "summary_large_image",
        title: saved.title,
        description: saved.description,
        images: [image],
      });
    });
  }

  it("has a plain saved description in both languages", () => {
    expect(texts("ru").saved.description).toBe(
      "Записи, отмеченные вами: аудиокниги, подкасты и YouTube-каналы.",
    );
    expect(texts("en").saved.description).toBe(
      "Records you marked: audiobooks, podcasts and YouTube channels.",
    );
    expect(texts("en").saved.description).not.toMatch(/[Ѐ-ӿ]/);
  });
});

describe("language switch on a 404 page", () => {
  const cases = [
    { path: "/nothing-here", lang: "ru", target: "en", href: "/en/nothing-here" },
    { path: "/en/nothing-here", lang: "en", target: "ru", href: "/nothing-here" },
    { path: "/item/missing", lang: "ru", target: "en", href: "/en/item/missing" },
    { path: "/en/item/missing", lang: "en", target: "ru", href: "/item/missing" },
  ] as const;

  for (const { path, lang, target, href } of cases) {
    it(`points from ${path} to the same path in the other language`, () => {
      mocks.pathname = path;
      const html = renderToStaticMarkup(<NotFoundView lang={lang} />);
      const anchors = [...html.matchAll(/<a\b[^>]*class="lang-switch"[^>]*>/g)].map(
        (match) => match[0],
      );

      expect(anchors).toHaveLength(1);
      expect(anchors[0]).toContain(`href="${href}"`);
      expect(anchors[0]?.toLowerCase()).toContain(`hreflang="${target}"`);
      expect(anchors[0]?.toLowerCase()).toContain(`lang="${target}"`);
    });
  }
});
