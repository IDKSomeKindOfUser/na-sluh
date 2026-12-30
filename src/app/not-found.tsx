import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowIcon } from "@/components/icons";
import { PageColor } from "@/components/page-color";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_COLOR, inkFor } from "@/home/format";

export default function NotFound() {
  const bg = DEFAULT_COLOR;
  const ink = inkFor(bg);
  return (
    <div
      className="page"
      style={{ "--bg": bg, "--ink": ink, backgroundColor: bg } as CSSProperties}
    >
      <PageColor color={bg} />
      <SiteHeader />
      <main className="wrap error">
        <h1>Такой записи нет</h1>
        <Link className="link" href="/catalog">
          В каталог
          <ArrowIcon />
        </Link>
      </main>
    </div>
  );
}
