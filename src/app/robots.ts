import type { MetadataRoute } from "next";
import { siteUrl } from "@/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // /saved stays open so the robot can read the noindex tag on the page.
      disallow: "/api/",
    },
    sitemap: [`${siteUrl()}/sitemap.xml`, `${siteUrl()}/en/sitemap.xml`],
  };
}
