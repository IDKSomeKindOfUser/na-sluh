import type { NextConfig } from "next";
import { databaseTarget, isServerAddress } from "./src/db/client";

const isDev = process.env.NODE_ENV === "development";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://www.youtube.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // Episodes play straight from the servers of their podcasts.
  "media-src https:",
  `connect-src 'self'${isDev ? " ws:" : ""}`,
  "form-action 'self'",
  "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const cacheHeader = {
  key: "Cache-Control",
  value: "public, s-maxage=3600, stale-while-revalidate=86400",
};

const nextConfig: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite"],
  // PGlite keeps its folder locked to one process, so local builds render in one worker.
  experimental: isServerAddress(databaseTarget()) ? {} : { cpus: 1 },
  async rewrites() {
    return {
      beforeFiles: [
        // The bare home page is static. With a choice in the address the server draws that choice.
        ...["do", "time", "pieces", "pick"].flatMap((key) => [
          {
            source: "/",
            destination: "/with-query/home",
            has: [{ type: "query" as const, key }],
          },
          {
            source: "/en",
            destination: "/en/with-query/home",
            has: [{ type: "query" as const, key }],
          },
        ]),
      ],
    };
  },
  async redirects() {
    const russianPaths = ["/", "/catalog", "/item/:slug", "/saved", "/privacy"];
    const englishPath = (source: string) => (source === "/" ? "/en" : `/en${source}`);
    return [
      // Rule A: the visitor chose English earlier.
      ...russianPaths.map((source) => ({
        source,
        destination: englishPath(source),
        permanent: false,
        has: [{ type: "cookie" as const, key: "lang", value: "en" }],
        // A Russian address asked for from an English page is the switch itself. Without
        // scripts it cannot change the cookie first.
        missing: [
          { type: "header" as const, key: "rsc" },
          { type: "header" as const, key: "referer", value: "https?://[^/]+/en([/?#].*)?" },
        ],
      })),
      // Rule B: a first visit in a browser without Russian.
      ...russianPaths.map((source) => ({
        source,
        destination: englishPath(source),
        permanent: false,
        has: [
          { type: "header" as const, key: "accept-language" },
          { type: "header" as const, key: "sec-fetch-dest", value: "document" },
        ],
        missing: [
          {
            type: "header" as const,
            key: "accept-language",
            value: "(.*[^a-zA-Z])?[rR][uU]([^a-zA-Z].*)?",
          },
          { type: "cookie" as const, key: "lang" },
          { type: "header" as const, key: "sec-fetch-site", value: "same-origin" },
        ],
      })),
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/sitemap.xml", headers: [cacheHeader] },
      { source: "/en/sitemap.xml", headers: [cacheHeader] },
      // Next marks the catalogue as uncacheable, but it holds nothing personal. Only documents:
      // a failed router request answers 200 with the error inside and must not be kept.
      ...["/catalog", "/en/catalog"].map((source) => ({
        source,
        missing: [{ type: "header" as const, key: "rsc" }],
        headers: [{ key: "Vercel-CDN-Cache-Control", value: cacheHeader.value }],
      })),
      {
        source: "/covers/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=2592000",
          },
        ],
      },
      {
        source: "/:icon(icon-192.png|icon-512.png|icon-maskable-512.png|og.png|og-en.png)",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
      ...["/with-query/:path*", "/en/with-query/:path*"].map((source) => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      })),
    ];
  },
};

export default nextConfig;
