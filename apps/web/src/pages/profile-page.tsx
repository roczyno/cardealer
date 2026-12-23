import { LoaderCircle } from "lucide-react";
import { Link, useParams } from "react-router";
import { describeError } from "@/api/auth";
import { ApiError } from "@/api/client";
import { usePublicProfile } from "@/api/ratings";
import { AuctionCard } from "@/components/auctions/auction-card";
import { RatingItem } from "@/components/ratings/rating-item";
import { Reputation } from "@/components/ratings/reputation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NotFoundPage } from "./not-found-page";

const initialsOf = (displayName: string) =>
  displayName
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** A user's public profile (open to everyone): Reputation, recent Ratings and Active Auctions. */
export function ProfilePage() {
  const { id = "" } = useParams();
  const profile = usePublicProfile(id);

  if (profile.error instanceof ApiError && profile.error.status === 404) return <NotFoundPage />;
  if (profile.isError) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-12">
        <Alert role="alert" variant="destructive" className="grid gap-3">
          <p>We couldn't load this profile. {describeError(profile.error)}</p>
          <Button variant="outline" className="justify-self-start" onClick={() => void profile.refetch()}>
            Try again
          </Button>
        </Alert>
      </section>
    );
  }
  if (!profile.data) {
    return (
      <section className="flex justify-center py-24" role="status" aria-label="Loading the profile">
        <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-hidden />
      </section>
    );
  }

  const { user, memberSince, reputation, recentRatings, activeAuctions, clockOffset } = profile.data;
  const since = new Date(memberSince).toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-10 px-4 py-12 sm:py-16">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <div
          className="grid size-20 shrink-0 place-items-center rounded-full bg-brand-teal/15 text-2xl font-semibold text-brand-ink"
          aria-hidden
        >
          {initialsOf(user.displayName)}
        </div>
        <div className="grid gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">{user.displayName}</h1>
          <p className="text-sm text-muted-foreground">Member since {since}</p>
          <Reputation reputation={reputation} size="lg" />
        </div>
      </header>

      <section aria-labelledby="ratings-heading" className="grid gap-4">
        <h2 id="ratings-heading" className="text-xl font-semibold tracking-tight">
          Recent Ratings
        </h2>
        {recentRatings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No Ratings yet. Buyers and Sellers rate each other after a Completed Sale.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2" aria-label="Recent Ratings">
            {recentRatings.map((rating) => (
              <li key={rating.id} className="rounded-xl border bg-card p-4">
                <RatingItem
                  rating={rating}
                  about={
                    <Link to={`/auctions/${rating.auction.id}`} className="underline-offset-4 hover:underline">
                      {rating.auction.title}
                    </Link>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="auctions-heading" className="grid gap-4">
        <h2 id="auctions-heading" className="text-xl font-semibold tracking-tight">
          Active Auctions
        </h2>
        {activeAuctions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{user.displayName} has no Active Auctions right now.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Active Auctions">
            {activeAuctions.map((auction) => (
              <li key={auction.id}>
                <AuctionCard auction={auction} clockOffset={clockOffset} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
