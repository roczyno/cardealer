import { CarFront } from "lucide-react";
import { Link } from "react-router";

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="CarDealer home">
      <span className="relative grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
        <CarFront className="size-5" aria-hidden />
        <span className="absolute -top-1 -right-1 size-3 rounded-full bg-accent ring-2 ring-background" />
      </span>
      <span className="text-lg">
        Car<span className="text-brand-ink">Dealer</span>
      </span>
    </Link>
  );
}
