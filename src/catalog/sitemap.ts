import { type Lang, localPath } from "@/i18n/lang";

export const SITEMAP_PART_SIZE = 40_000;

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9";
const PART_SEGMENT = /^([1-9][0-9]*)\.xml$/;

function assertPartSize(partSize: number): void {
  if (!Number.isInteger(partSize) || partSize < 1) {
    throw new RangeError("Размер части должен быть положительным целым числом");
  }
}

/** The first part also holds "/" and "/catalog", so it has room for two fewer records. */
function firstPartRecords(partSize: number): number {
  return Math.max(0, partSize - 2);
}

export function sitemapPartCount(recordCount: number, partSize = SITEMAP_PART_SIZE): number {
  assertPartSize(partSize);
  const first = firstPartRecords(partSize);
  const total = Math.max(0, recordCount);
  if (total <= first) return 1;
  return 1 + Math.ceil((total - first) / partSize);
}

/** One-based part number to the record slice it takes. */
export function sitemapPartRange(
  part: number,
  partSize = SITEMAP_PART_SIZE,
): { limit: number; offset: number } {
  assertPartSize(partSize);
  if (!Number.isInteger(part) || part < 1) {
    throw new RangeError("Номер части должен быть положительным целым числом");
  }
  if (part === 1) return { limit: firstPartRecords(partSize), offset: 0 };
  return {
    limit: partSize,
    offset: firstPartRecords(partSize) + (part - 2) * partSize,
  };
}

/** The route segment like "12.xml" to a part number, or null for anything else. */
export function parseSitemapPart(segment: string): number | null {
  const match = PART_SEGMENT.exec(segment);
  if (match === null) return null;
  const part = Number(match[1]);
  return Number.isSafeInteger(part) ? part : null;
}

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&apos;";
      default:
        return char;
    }
  });
}

function baseWithoutSlash(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

export function sitemapIndexXml(baseUrl: string, partCount: number, lang: Lang = "ru"): string {
  const base = baseWithoutSlash(baseUrl);
  const prefix = lang === "en" ? "/en" : "";
  const count = Math.max(1, Math.floor(partCount));
  const maps = Array.from(
    { length: count },
    (_, index) =>
      `<sitemap><loc>${escapeXml(`${base}${prefix}/sitemaps/${index + 1}.xml`)}</loc></sitemap>`,
  );
  return [XML_HEADER, `<sitemapindex xmlns="${SITEMAP_NS}">`, ...maps, "</sitemapindex>"].join(
    "\n",
  );
}

export function sitemapUrlSetXml(
  baseUrl: string,
  part: number,
  slugs: string[],
  lang: Lang = "ru",
): string {
  const base = baseWithoutSlash(baseUrl);
  const paths = part === 1 ? ["/", "/catalog"] : [];
  const urls = [
    ...paths.map((path) => `${base}${localPath(lang, path)}`),
    ...slugs.map((slug) => `${base}${localPath(lang, `/item/${slug}`)}`),
  ].map((url) => `<url><loc>${escapeXml(url)}</loc></url>`);
  return [XML_HEADER, `<urlset xmlns="${SITEMAP_NS}">`, ...urls, "</urlset>"].join("\n");
}
