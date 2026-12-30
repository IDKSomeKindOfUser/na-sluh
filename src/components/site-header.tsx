import Link from "next/link";
import { CatalogueIcon, LogoIcon } from "./icons";

export function SiteHeader() {
  return (
    <header className="row wrap">
      <Link href="/" className="brand">
        <LogoIcon />
        На слух
      </Link>
      <nav aria-label="Разделы">
        <Link href="/catalog">
          <CatalogueIcon />
          Каталог
        </Link>
      </nav>
    </header>
  );
}
