import type { Sale } from "@cardealer/contracts";
import { CarFront, ChevronRight, LoaderCircle } from "lucide-react";
import { Link } from "react-router";
import { describeError } from "@/api/auth";
import { useMySales } from "@/api/sales";
import { counterpartOf, SaleStatusBadge, selfOf } from "@/components/sales/sale-status";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatPesewas } from "@/lib/format";

function SaleRow({ sale }: { sale: Sale }) {
  const { vehicle, coverPhoto } = sale.auction;
  const counterpart = counterpartOf(sale);
  const waitingOnMe = sale.status === "PENDING" && !selfOf(sale).confirmedAt;
  return (
    <li>
      <Link
        to={`/sales/${sale.id}`}
        className="flex items-center gap-4 rounded-xl border bg-card p-3 transition-shadow hover:shadow-md sm:p-4"
      >
        {coverPhoto ? (
          <img src={coverPhoto.url} alt="" className="size-16 shrink-0 rounded-lg bg-secondary object-cover sm:size-20" />
        ) : (
          <div className="grid size-16 shrink-0 place-items-center rounded-lg bg-secondary text-muted-foreground sm:size-20" aria-hidden>
            <CarFront className="size-7" />
          </div>
        )}
        <div className="grid min-w-0 flex-1 gap-1">
          <p className="truncate font-medium">{sale.auction.title}</p>
          <p className="text-sm text-muted-foreground">
            {vehicle.year} {vehicle.make} {vehicle.model} · {sale.role === "SELLER" ? "Sold to" : "Bought from"}{" "}
            {counterpart.displayName}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{formatPesewas(sale.amount)}</span>
            <SaleStatusBadge status={sale.status} />
            {waitingOnMe && <span className="text-xs font-medium text-destructive">Needs your confirmation</span>}
          </div>
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}

/** Every Sale the user is a party to (behind RequireAuth). */
export function SalesPage() {
  const sales = useMySales();
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-12 sm:py-16">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Your Sales</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Cars you won or sold. Settle each one with the other party, then confirm it here.
        </p>
      </div>
      {sales.isPending ? (
        <div className="grid place-items-center py-12 text-muted-foreground" role="status" aria-label="Loading your Sales">
          <LoaderCircle className="size-6 animate-spin" aria-hidden />
        </div>
      ) : sales.isError ? (
        <Alert role="alert" variant="destructive" className="grid gap-3">
          <p>We couldn't load your Sales. {describeError(sales.error)}</p>
          <Button variant="outline" className="justify-self-start" onClick={() => void sales.refetch()}>
            Try again
          </Button>
        </Alert>
      ) : sales.data.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <p>No Sales yet. When you win an Auction, or one of yours sells, it appears here.</p>
          <Button variant="outline" className="mt-4" asChild>
            <Link to="/auctions">Browse Auctions</Link>
          </Button>
        </div>
      ) : (
        <ul className="grid gap-3" aria-label="Sales">
          {sales.data.map((sale) => (
            <SaleRow key={sale.id} sale={sale} />
          ))}
        </ul>
      )}
    </div>
  );
}
