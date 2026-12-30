import Link from "next/link";
import { BookmarkIcon, CatalogueIcon, LogoIcon } from "./icons";

export function SiteHeader({ current }: { current?: "catalog" | "saved" }) {
  return (
    <header className="row wrap">
      <Link href="/" className="brand">
        <LogoIcon />
        На слух
      </Link>
      <nav aria-label="Разделы">
        <Link href="/catalog" aria-current={current === "catalog" ? "page" : undefined}>
          <CatalogueIcon />
          Каталог
        </Link>
        <Link
          href="/saved"
          aria-label="Отложенное"
          aria-current={current === "saved" ? "page" : undefined}
        >
          <BookmarkIcon />
          <span className="nav-label">Отложенное</span>
        </Link>
      </nav>
    </header>
  );
}
