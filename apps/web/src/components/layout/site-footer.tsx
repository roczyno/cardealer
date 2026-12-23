import { Link } from "react-router";
import { Logo } from "./logo";

export function SiteFooter() {
  const apiDocsUrl = `${import.meta.env.VITE_API_URL ?? ""}/api/v1/docs/`;
  return (
    <footer className="border-t bg-secondary/60">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-[2fr_1fr_1fr]">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-sm text-sm text-muted-foreground">
            Timed car auctions across Ghana. Bid live, buy with confidence, sell to the highest bidder.
          </p>
        </div>
        <nav aria-label="Marketplace" className="space-y-2 text-sm">
          <h2 className="font-semibold">Marketplace</h2>
          <ul className="space-y-1 text-muted-foreground">
            <li><Link className="hover:text-foreground" to="/auctions">Browse auctions</Link></li>
            <li><Link className="hover:text-foreground" to="/sell">Sell a car</Link></li>
          </ul>
        </nav>
        <nav aria-label="Developers" className="space-y-2 text-sm">
          <h2 className="font-semibold">Developers</h2>
          <ul className="space-y-1 text-muted-foreground">
            <li><a className="hover:text-foreground" href={apiDocsUrl}>API docs</a></li>
          </ul>
        </nav>
      </div>
      <div className="border-t">
        <p className="mx-auto max-w-6xl px-4 py-4 text-xs text-muted-foreground">
          © {new Date().getFullYear()} CarDealer. Amounts in GHS.
        </p>
      </div>
    </footer>
  );
}
