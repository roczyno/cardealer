import type { BidderDashboard, SaleAwaitingAction, SellerDashboard } from "@cardealer/contracts";
import { CarFront, ChevronRight, LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import type { ServerClock } from "@/api/auctions";
import { useBidderDashboard, useSellerDashboard } from "@/api/dashboards";
import { MyListRow } from "@/components/auctions/my-list";
import { DailyColumnChart } from "@/components/dashboards/daily-column-chart";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { SaleStatusBadge } from "@/components/sales/sale-status";
import { formatPesewas } from "@/lib/format";
import { cn } from "@/lib/utils";

const VIEWS = [
  { id: "selling", label: "Selling" },
  { id: "bidding", label: "Bidding" },
] as const;
type View = (typeof VIEWS)[number]["id"];

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

/** A stat tile: label, value and an optional line of context. */
function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <header>
        <h2 className="text-lg font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </header>
      {children}
    </section>
  );
}

function Loading() {
  return (
    <div className="flex justify-center py-16">
      <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-label="Loading" />
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center text-sm">{children}</div>;
}

/** Pending Sales waiting for the caller's confirmation. */
function SalesAwaitingAction({ sales }: { sales: SaleAwaitingAction[] }) {
  if (sales.length === 0) return null;
  return (
    <Section title="Sales awaiting your action" description="Settle each one with the other party, then confirm it.">
      <ul aria-label="Sales awaiting your action" className="divide-y overflow-hidden rounded-xl border bg-card">
        {sales.map((sale) => (
          <li key={sale.id}>
            <Link to={`/sales/${sale.id}`} className="flex items-center gap-4 p-3 hover:bg-secondary/40 sm:p-4">
              {sale.auction.coverPhoto ? (
                <img src={sale.auction.coverPhoto.url} alt="" className="size-14 shrink-0 rounded-lg bg-secondary object-cover" />
              ) : (
                <div className="grid size-14 shrink-0 place-items-center rounded-lg bg-secondary text-muted-foreground" aria-hidden>
                  <CarFront className="size-6" />
                </div>
              )}
              <div className="grid min-w-0 flex-1 gap-0.5">
                <p className="truncate font-medium">{sale.auction.title}</p>
                <p className="text-sm text-muted-foreground">
                  {formatPesewas(sale.amount)} ·{" "}
                  {sale.otherPartyConfirmed
                    ? `The ${sale.role === "SELLER" ? "Winner" : "Seller"} has confirmed; your turn`
                    : "Neither of you has confirmed yet"}
                </p>
              </div>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Views and Bids per day for one of the Seller's Auctions, picked from a list. */
function AuctionPerformance({ dashboard }: { dashboard: SellerDashboard }) {
  const [selected, setSelected] = useState<string | undefined>();
  const item = dashboard.auctions.find((entry) => entry.auction.id === selected) ?? dashboard.auctions[0];
  if (!item) return null;
  return (
    <Section title="Auction performance" description="Views count each viewer once a day. Your own visits are not counted.">
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium sm:max-w-md">
          Auction
          <NativeSelect value={item.auction.id} onChange={(event) => setSelected(event.target.value)}>
            {dashboard.auctions.map((entry) => (
              <option key={entry.auction.id} value={entry.auction.id}>
                {entry.auction.title}
              </option>
            ))}
          </NativeSelect>
        </label>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Views</dt>
            <dd className="font-semibold tabular-nums">{item.views.toLocaleString()}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Bids</dt>
            <dd className="font-semibold tabular-nums">{item.bids.toLocaleString()}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Watching</dt>
            <dd className="font-semibold tabular-nums">{item.watchers.toLocaleString()}</dd>
          </div>
        </dl>
        {item.daily.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to chart until it is listed.</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-2">
            <DailyColumnChart title="Views per day" unit={["view", "views"]} data={item.daily.map(({ day, views }) => ({ day, value: views }))} />
            <DailyColumnChart title="Bids per day" unit={["Bid", "Bids"]} data={item.daily.map(({ day, bids }) => ({ day, value: bids }))} />
          </div>
        )}
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm" aria-label="Your Auctions">
          <thead className="text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="px-4 py-2 font-medium">
                Auction
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Views
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Bids
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Watching
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Current Bid
              </th>
            </tr>
          </thead>
          <tbody>
            {dashboard.auctions.map((entry) => (
              <tr key={entry.auction.id} className="border-b last:border-0">
                <th scope="row" className="max-w-64 truncate px-4 py-2 font-medium">
                  <Link to={`/auctions/${entry.auction.id}`} className="hover:underline">
                    {entry.auction.title}
                  </Link>
                </th>
                <td className="px-4 py-2 text-right tabular-nums">{entry.views.toLocaleString()}</td>
                <td className="px-4 py-2 text-right tabular-nums">{entry.bids.toLocaleString()}</td>
                <td className="px-4 py-2 text-right tabular-nums">{entry.watchers.toLocaleString()}</td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {entry.auction.currentBid === null ? "–" : formatPesewas(entry.auction.currentBid)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function SellingView() {
  const query = useSellerDashboard();
  if (query.isError) return <Alert variant="destructive">We couldn't load your dashboard. Try again in a moment.</Alert>;
  if (query.isPending) return <Loading />;
  const dashboard = query.data;
  const { totals } = dashboard;
  if (totals.auctions === 0) {
    return (
      <Empty>
        <p className="font-medium">You haven't listed a car yet.</p>
        <Button asChild>
          <Link to="/sell">Sell a car</Link>
        </Button>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      <dl aria-label="Selling totals" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Revenue"
          value={formatPesewas(totals.revenue)}
          note={`From ${totals.completedSales} Completed ${totals.completedSales === 1 ? "Sale" : "Sales"}`}
        />
        <Stat
          label="Sell-through rate"
          value={totals.sellThroughRate === null ? "–" : `${Math.round(totals.sellThroughRate * 100)}%`}
          note={totals.closed === 0 ? "None closed yet" : `${totals.sold} of ${totals.closed} closed Auctions sold`}
        />
        <Stat label="Views" value={compact.format(totals.views)} note={`Across ${totals.auctions} ${totals.auctions === 1 ? "Auction" : "Auctions"}`} />
        <Stat label="Bids" value={compact.format(totals.bids)} />
        <Stat label="Watching" value={compact.format(totals.watchers)} note="On your open Auctions" />
      </dl>
      <SalesAwaitingAction sales={dashboard.salesAwaitingAction} />
      <AuctionPerformance dashboard={dashboard} />
    </div>
  );
}

const STANDING = {
  WINNING: { label: "Winning", className: "bg-primary/15 text-brand-ink" },
  OUTBID: { label: "Outbid", className: "bg-amber-100 text-amber-900" },
} as const;

function BiddingView() {
  const query = useBidderDashboard();
  if (query.isError) return <Alert variant="destructive">We couldn't load your dashboard. Try again in a moment.</Alert>;
  if (query.isPending) return <Loading />;
  const dashboard: BidderDashboard & ServerClock = query.data;
  const { totals } = dashboard;
  return (
    <div className="flex flex-col gap-8">
      <dl aria-label="Bidding totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Winning" value={totals.winning} note="Open Auctions where you hold the Current Bid" />
        <Stat label="Outbid" value={totals.outbid} note="Open Auctions where someone bid higher" />
        <Stat label="Auctions won" value={totals.won} />
        <Stat label="Sales awaiting action" value={totals.salesAwaitingAction} />
      </dl>
      <SalesAwaitingAction sales={dashboard.salesAwaitingAction} />
      <Section title="Active Bids" description="Open Auctions you've bid on, ending soonest first.">
        {dashboard.activeBids.length === 0 ? (
          <Empty>
            <p className="font-medium">You have no Bids on open Auctions.</p>
            <Button asChild>
              <Link to="/auctions">Browse Auctions</Link>
            </Button>
          </Empty>
        ) : (
          <ul aria-label="Active Bids" className="divide-y overflow-hidden rounded-xl border bg-card">
            {dashboard.activeBids.map((bid) => (
              <li key={bid.auction.id}>
                <MyListRow
                  auction={bid.auction}
                  clockOffset={dashboard.clockOffset}
                  badge={
                    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", STANDING[bid.standing].className)}>
                      {STANDING[bid.standing].label}
                    </span>
                  }
                  figures={
                    <dl className="grid grid-cols-[auto_auto] gap-x-3 sm:justify-end">
                      <dt className="text-muted-foreground">Your highest Bid</dt>
                      <dd className="font-semibold">{formatPesewas(bid.myHighestBid)}</dd>
                      <dt className="text-muted-foreground">Current Bid</dt>
                      <dd className="font-semibold">{formatPesewas(bid.auction.currentBid ?? bid.myHighestBid)}</dd>
                    </dl>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Auctions won">
        {dashboard.won.length === 0 ? (
          <Empty>
            <p className="font-medium">You haven't won an Auction yet.</p>
          </Empty>
        ) : (
          <ul aria-label="Auctions won" className="divide-y overflow-hidden rounded-xl border bg-card">
            {dashboard.won.map((won) => (
              <li key={won.auction.id}>
                <MyListRow
                  auction={won.auction}
                  clockOffset={dashboard.clockOffset}
                  badge={won.sale && <SaleStatusBadge status={won.sale.status} />}
                  figures={
                    <dl className="grid grid-cols-[auto_auto] gap-x-3 sm:justify-end">
                      <dt className="text-muted-foreground">Winning amount</dt>
                      <dd className="font-semibold">{formatPesewas(won.amount)}</dd>
                    </dl>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

/** `/dashboard`: how the user's Auctions are doing (Selling) and where they stand as a Bidder (Bidding). */
export function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "bidding" ? "bidding" : "selling";
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground">How your Auctions are doing, and where you stand on the ones you bid on.</p>
        </div>
        <div role="tablist" aria-label="Dashboard" className="inline-flex rounded-lg border bg-muted p-1">
          {VIEWS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              id={`dashboard-tab-${option.id}`}
              aria-selected={view === option.id}
              aria-controls="dashboard-panel"
              onClick={() => setParams(option.id === "selling" ? {} : { view: option.id }, { replace: true })}
              className={cn(
                "rounded-md px-4 py-1.5 text-sm font-medium text-muted-foreground transition-colors",
                view === option.id && "bg-background text-foreground shadow-sm",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </header>
      <div role="tabpanel" id="dashboard-panel" aria-labelledby={`dashboard-tab-${view}`}>
        {view === "selling" ? <SellingView /> : <BiddingView />}
      </div>
    </div>
  );
}
