import { texts } from "@/i18n/texts";

export const dynamic = "force-static";

export function GET(): Response {
  const { name, description } = texts("en").site;
  const manifest = {
    name,
    short_name: name,
    description,
    lang: "en",
    start_url: "/en",
    display: "standalone",
    background_color: "#086775",
    theme_color: "#086775",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
