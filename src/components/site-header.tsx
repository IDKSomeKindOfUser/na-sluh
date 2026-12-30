import Link from "next/link";
import { CatalogueIcon, LogoIcon } from "./icons";

export function SiteHeader({ current }: { current?: "catalog" }) {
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
      </nav>
    </header>
  );
}
