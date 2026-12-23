import { BidErrorCode, type Auction, type Bid } from "@cardealer/contracts";
import { CircleCheck, Gavel, Trophy, Zap } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { describeError } from "@/api/auth";
import { useBuyNow, useCloseAuction, useDeleteAuction, usePlaceBid } from "@/api/auctions";
import { ApiError } from "@/api/client";
import { loginPath } from "@/auth/route-guards";
import { useSession } from "@/auth/session";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { formatPesewas, parseWhole } from "@/lib/format";
import { Countdown } from "./countdown";

const dateTime = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

interface BidPanelProps {
  auction: Auction;
  clockOffset: number;
  /** Newest first; the first is the Current Bid. Undefined while loading. */
  bids: Bid[] | undefined;
}

/**
 * The Current Bid, the next valid amount and the countdown, kept live by the page; then what the viewer
 * can do: bid, Buy Now (after a confirmation), log in or verify first, or as the Seller close or delete
 * before the first Bid.
 */
export function BidPanel({ auction, clockOffset, bids }: BidPanelProps) {
  const session = useSession();
  const userId = session.status === "signed-in" ? session.user.id : null;
  const hasBids = auction.currentBid !== null;
  const leader = bids?.[0]?.bidder.id ?? null;
  const isSeller = userId === auction.seller.id;
  const isLeader = userId !== null && userId === leader;

  return (
    <section aria-label="Bid panel" className="grid gap-5 rounded-xl border bg-card p-5 shadow-xs">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-sm text-muted-foreground">{hasBids ? "Current Bid" : "Starting Bid"}</p>
          <p className="text-3xl font-bold tracking-tight" aria-label={hasBids ? "Current Bid" : "Starting Bid"}>
            {formatPesewas(auction.currentBid ?? auction.startingBid)}
          </p>
          <p className="text-sm text-muted-foreground">{auction.bidCount === 1 ? "1 Bid" : `${auction.bidCount} Bids`}</p>
        </div>
        <div className="text-right">
          <p className="text-sm text-muted-foreground">{auction.status === "SCHEDULED" ? "Bidding opens" : "Time left"}</p>
          <p className="text-lg font-semibold" aria-label="Time left">
            <Countdown auction={auction} clockOffset={clockOffset} />
          </p>
          <p className="text-xs text-muted-foreground">
            {auction.status === "CLOSED" || auction.status === "REMOVED" ? "" : `Ends ${dateTime.format(new Date(auction.endsAt))}`}
          </p>
        </div>
      </div>

      {(auction.status === "SCHEDULED" || auction.status === "ACTIVE") && (
        <div className="flex items-baseline justify-between gap-3 rounded-lg bg-secondary px-4 py-3">
          <span className="text-sm text-muted-foreground">Next Bid at least</span>
          <span className="text-lg font-semibold">{formatPesewas(auction.minimumBid)}</span>
        </div>
      )}

      <PanelActions auction={auction} userId={userId} isSeller={isSeller} isLeader={isLeader} />
    </section>
  );
}

interface ActionsProps {
  auction: Auction;
  userId: string | null;
  isSeller: boolean;
  isLeader: boolean;
}

function PanelActions({ auction, userId, isSeller, isLeader }: ActionsProps) {
  const session = useSession();
  const location = useLocation();

  if (auction.status === "REMOVED") {
    return (
      <Alert variant="destructive">
        CarDealer removed this Auction{auction.removal ? `: ${auction.removal.reason}` : "."} It doesn't accept Bids and has no
        Winner.
      </Alert>
    );
  }
  if (auction.status === "CLOSED") return <ClosedOutcome auction={auction} isLeader={isLeader} isSeller={isSeller} />;
  if (isSeller) return <SellerActions auction={auction} />;
  if (session.status === "loading") return null;
  if (userId === null) {
    return (
      <Button asChild size="lg">
        <Link to={loginPath(location.pathname)}>Log in to bid</Link>
      </Button>
    );
  }
  if (session.status === "signed-in" && !session.user.verified) {
    return (
      <Alert>
        Verify your email to bid. Open the link we sent you, or{" "}
        <Link to="/account" className="font-medium underline">
          send a new one
        </Link>
        .
      </Alert>
    );
  }
  if (auction.status === "SCHEDULED") {
    return <p className="text-sm text-muted-foreground">Bidding opens {dateTime.format(new Date(auction.startsAt))}.</p>;
  }
  return (
    <div className="grid gap-4">
      {isLeader ? (
        <LeaderNotice />
      ) : (
        <BidForm auction={auction} />
      )}
      {auction.buyNowAvailable && auction.buyNowPrice !== null && <BuyNow auction={auction} buyNowPrice={auction.buyNowPrice} />}
    </div>
  );
}

/**
 * Replaces the Bid form once the user leads. Placing a Bid removes the focused form, so focus moves
 * here (instead of being lost to the page) and screen readers hear the outcome.
 */
function LeaderNotice() {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus();
  }, []);
  return (
    <p
      ref={ref}
      role="status"
      tabIndex={-1}
      className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-sm font-medium text-brand-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <CircleCheck className="size-4" aria-hidden />
      You hold the highest Bid.
    </p>
  );
}

function BidForm({ auction }: { auction: Auction }) {
  const placeBid = usePlaceBid(auction.id);
  // What the bidder typed, in cedis; until they type, the field shows the next valid amount.
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [placed, setPlaced] = useState<number | null>(null);
  const inputId = useId();
  const minimumCedis = Math.ceil(auction.minimumBid / 100);
  const value = typed ?? String(minimumCedis);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setPlaced(null);
    const cedis = parseWhole(value);
    if (cedis === null) return setProblem("Enter a whole number of cedis.");
    if (cedis * 100 < auction.minimumBid) return setProblem(`Bid at least ${formatPesewas(auction.minimumBid)}.`);
    setProblem(null);
    placeBid.mutate(cedis * 100, {
      onSuccess: ({ bid }) => {
        setTyped(null);
        setPlaced(bid.amount);
      },
      onError: (error) => {
        if (
          error instanceof ApiError &&
          (error.code === BidErrorCode.BelowMinimumIncrement || error.code === BidErrorCode.BelowStartingBid)
        ) {
          setTyped(null);
        }
      },
    });
  };

  const error = problem ?? (placeBid.error ? describeError(placeBid.error) : null);

  return (
    <form onSubmit={submit} noValidate className="grid gap-2" aria-label="Place a Bid">
      <label htmlFor={inputId} className="text-sm font-medium">
        Your Bid (GH₵)
      </label>
      <div className="flex gap-2">
        <Input
          id={inputId}
          inputMode="numeric"
          value={value}
          onChange={(event) => {
            setTyped(event.target.value);
            setProblem(null);
          }}
          aria-invalid={Boolean(error)}
          aria-describedby={`${inputId}-hint`}
          className="h-11 text-base font-semibold"
        />
        <Button type="submit" size="lg" disabled={placeBid.isPending}>
          <Gavel aria-hidden />
          {placeBid.isPending ? "Placing…" : "Place Bid"}
        </Button>
      </div>
      {error ? (
        <p id={`${inputId}-hint`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : placed !== null ? (
        <p id={`${inputId}-hint`} role="status" className="text-sm font-medium text-brand-ink">
          Your Bid of {formatPesewas(placed)} was placed.
        </p>
      ) : (
        <p id={`${inputId}-hint`} className="text-xs text-muted-foreground">
          Bids are binding and can't be withdrawn.
        </p>
      )}
    </form>
  );
}

function BuyNow({ auction, buyNowPrice }: { auction: Auction; buyNowPrice: number }) {
  const buyNow = useBuyNow(auction.id);
  const [open, setOpen] = useState(false);
  const price = formatPesewas(buyNowPrice);
  return (
    <>
      <Button type="button" variant="accent" size="lg" onClick={() => setOpen(true)}>
        <Zap aria-hidden />
        Buy Now for {price}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) buyNow.reset();
        }}
        title={`Buy this car for ${price}?`}
        description={
          <>
            <p>
              You'll win “{auction.title}” at once, the Auction closes, and you agree to complete the Sale with the Seller.
              This can't be undone.
            </p>
          </>
        }
        confirmLabel={`Buy Now for ${price}`}
        pending={buyNow.isPending}
        onConfirm={() => buyNow.mutate(undefined, { onSuccess: () => setOpen(false) })}
      >
        {buyNow.error && (
          <Alert role="alert" variant="destructive">
            {describeError(buyNow.error)}
          </Alert>
        )}
      </ConfirmDialog>
    </>
  );
}

function ClosedOutcome({ auction, isLeader, isSeller }: { auction: Auction; isLeader: boolean; isSeller: boolean }) {
  const sold = auction.outcome === "WINNER" || (auction.outcome === null && auction.currentBid !== null);
  if (sold && isLeader) {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-accent/20 px-4 py-3 font-semibold">
        <Trophy className="size-5 text-brand-ink" aria-hidden />
        You won this Auction{auction.closeReason === "BUY_NOW" ? " with Buy Now" : ""}.
      </p>
    );
  }
  const how =
    auction.closeReason === "BUY_NOW"
      ? `Sold with Buy Now for ${formatPesewas(auction.currentBid ?? 0)}.`
      : sold
        ? `Sold for ${formatPesewas(auction.currentBid ?? 0)}.`
        : auction.closeReason === "SELLER_CLOSED"
          ? "Closed early by the Seller, unsold."
          : "Ended without Bids, unsold.";
  return (
    <p className="rounded-lg bg-muted px-4 py-3 text-sm">
      This Auction has ended. {how}
      {isSeller && sold && " The Winner will be in touch to complete the Sale."}
    </p>
  );
}

function SellerActions({ auction }: { auction: Auction }) {
  const close = useCloseAuction(auction.id);
  const remove = useDeleteAuction(auction.id);
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<"close" | "delete" | null>(null);
  const canWithdraw = auction.bidCount === 0;
  const pending = close.isPending || remove.isPending;
  const error = close.error ?? remove.error;

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        This is your Auction.{" "}
        {canWithdraw ? "Until the first Bid you can close it early or delete it." : "It has Bids, so it runs to its end time."}
      </p>
      {canWithdraw && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setConfirm("close")}>
            Close early
          </Button>
          <Button
            type="button"
            variant="outline"
            className="border-destructive/40 text-destructive hover:bg-destructive/5"
            onClick={() => setConfirm("delete")}
          >
            Delete
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirm(null);
            close.reset();
            remove.reset();
          }
        }}
        title={confirm === "delete" ? "Delete this Auction?" : "Close this Auction early?"}
        description={
          confirm === "delete"
            ? "It disappears from the marketplace and can't be restored."
            : "Bidding stops now and the Auction ends unsold. It stays visible as ended."
        }
        confirmLabel={confirm === "delete" ? "Delete Auction" : "Close Auction"}
        destructive
        pending={pending}
        onConfirm={() =>
          confirm === "delete"
            ? remove.mutate(undefined, { onSuccess: () => void navigate("/my-auctions", { replace: true }) })
            : close.mutate(undefined, { onSuccess: () => setConfirm(null) })
        }
      >
        {error && (
          <Alert role="alert" variant="destructive">
            {describeError(error)}
          </Alert>
        )}
      </ConfirmDialog>
    </div>
  );
}
