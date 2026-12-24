import { Gavel, ShieldCheck, Timer } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { ApiStatus } from "@/components/api-status";
import { AuctionRail } from "@/components/auctions/auction-rail";
import { FeaturedCarousel } from "@/components/auctions/featured-carousel";
import { HomeSearch } from "@/components/search/home-search";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

const highlights = [
  { icon: Timer, title: "Timed auctions", text: "Every auction has a clear end time, extended when bidding heats up at the last minute." },
  { icon: Gavel, title: "Live bidding", text: "See the current bid change the moment someone bids, without reloading." },
  { icon: ShieldCheck, title: "Verified people", text: "Only verified users can list a car or place a bid." },
];

export function HomePage() {
  const [params] = useSearchParams();
  return (
    <>
      <section className="bg-linear-to-b from-secondary to-background">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:py-24">
          {params.get("account") === "deleted" && (
            <Alert role="status" className="w-full">
              Your account has been deleted and you have been signed out everywhere.
            </Alert>
          )}
          <ApiStatus />
          <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-balance sm:text-5xl">
            Buy and sell cars across Ghana, <span className="text-brand-ink">one live auction</span> at a time.
          </h1>
          <p className="max-w-2xl text-lg text-muted-foreground">
            List your car in minutes, watch bids arrive in real time, and hand over the keys to the highest bidder.
          </p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Button size="lg" asChild>
              <Link to="/auctions">Browse auctions</Link>
            </Button>
            <Button size="lg" variant="accent" asChild>
              <Link to="/sell">Sell your car</Link>
            </Button>
          </div>
          <HomeSearch />
        </div>
      </section>

      <FeaturedCarousel />
      <AuctionRail
        id="ending-soon"
        title="Ending soon"
        description="Last chance to bid on these cars."
        query={{ status: ["ACTIVE"], sort: "ENDING_SOONEST", pageSize: 4 }}
        seeAllTo="/auctions?status=ACTIVE&sort=ENDING_SOONEST"
        empty="No Auctions are open for bidding right now. Check back soon."
      />
      <AuctionRail
        id="newly-listed"
        title="Newly listed"
        description="The latest cars put up for auction."
        query={{ status: ["ACTIVE", "SCHEDULED"], sort: "NEWEST", pageSize: 4 }}
        seeAllTo="/auctions?status=ACTIVE,SCHEDULED&sort=NEWEST"
        empty="Nothing new yet. Be the first to list a car."
      />

      <section aria-labelledby="why-heading" className="mx-auto max-w-6xl px-4 py-16">
        <h2 id="why-heading" className="sr-only">Why CarDealer</h2>
        <ul className="grid gap-6 sm:grid-cols-3">
          {highlights.map(({ icon: Icon, title, text }) => (
            <li key={title} className="rounded-xl border bg-card p-6">
              <Icon className="mb-4 size-6 text-brand-ink" aria-hidden />
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
