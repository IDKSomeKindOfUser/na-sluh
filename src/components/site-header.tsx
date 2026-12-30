import { BookmarkIcon, CatalogueIcon, LogoIcon } from "./icons";
import { PendingLink } from "./pending-link";

export function SiteHeader({ current }: { current?: "catalog" | "saved" }) {
  return (
    <header className="row wrap">
      <PendingLink href="/" className="brand" aria-label="На слух">
        <LogoIcon />
        <span className="label" aria-hidden="true">
          {[..."На слух"].map((char) => (
            <span className="letter" key={char}>
              {char}
            </span>
          ))}
        </span>
      </PendingLink>
      <nav aria-label="Разделы">
        {/* The catalogue is rendered on request, so it is loaded in full ahead of the click. */}
        <PendingLink
          href="/catalog"
          prefetch
          aria-current={current === "catalog" ? "page" : undefined}
        >
          <CatalogueIcon />
          Каталог
        </PendingLink>
        <PendingLink
          href="/saved"
          aria-label="Отложенное"
          aria-current={current === "saved" ? "page" : undefined}
        >
          <BookmarkIcon />
          <span className="nav-label">Отложенное</span>
        </PendingLink>
      </nav>
    </header>
  );
}
