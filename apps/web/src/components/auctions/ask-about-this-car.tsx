import {
  AiErrorCode,
  MAX_AUCTION_QUESTION_LENGTH,
  type AiQuotaExceededDetails,
  type AuctionAnswer,
  type AuctionField,
} from "@cardealer/contracts";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { isAiUnavailableError, useAiFeatureAvailable } from "@/api/ai";
import { useAskAboutAuction } from "@/api/ask-about-car";
import { useAuction } from "@/api/auctions";
import { ApiError } from "@/api/client";
import { loginPath } from "@/auth/route-guards";
import { useSession } from "@/auth/session";
import { AskSellerButton } from "@/components/conversations/ask-seller-button";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** How each source field is named to buyers. */
export const AUCTION_FIELD_LABELS: Record<AuctionField, string> = {
  TITLE: "Title",
  MAKE: "Make",
  MODEL: "Model",
  YEAR: "Year",
  MILEAGE: "Mileage",
  ENGINE_SIZE: "Engine size",
  COLOUR: "Colour",
  TRANSMISSION: "Transmission",
  FUEL_TYPE: "Fuel type",
  BODY_TYPE: "Body type",
  CONDITION_ISSUES: "Condition checklist",
  CONDITION_NOTES: "Condition notes",
  DESCRIPTION: "Description",
  VIN: "VIN",
  LOCATION: "Location",
  STATUS: "Status",
  STARTING_BID: "Starting Bid",
  BUY_NOW_PRICE: "Buy Now Price",
  CURRENT_BID: "Current Bid",
  BID_COUNT: "Bids",
  STARTS_AT: "Start time",
  ENDS_AT: "End time",
};

const EXAMPLES = ["Any scratches or dents?", "Has the timing belt been replaced?", "Does it have a reverse camera?"];

function Sources({ sources }: { sources: AuctionAnswer["sources"] }) {
  if (sources.fields.length === 0 && sources.photos.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium text-muted-foreground">Based on</p>
      <ul aria-label="Sources" className="flex flex-wrap items-center gap-2">
        {sources.fields.map((field) => (
          <li key={field} className="rounded-full border bg-background px-2.5 py-0.5 text-xs font-medium">
            {AUCTION_FIELD_LABELS[field]}
          </li>
        ))}
        {sources.photos.map((photo) => (
          <li key={photo.id}>
            <a
              href={photo.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 rounded-full border bg-background py-0.5 pr-2.5 pl-0.5 text-xs font-medium hover:bg-secondary"
            >
              <img src={photo.url} alt="" className="size-6 rounded-full object-cover" />
              Photo {photo.number}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Answer({ answer, sellerId }: { answer: AuctionAnswer; sellerId: string }) {
  return (
    <section aria-label="Answer" className="flex flex-col gap-3 rounded-lg border bg-secondary/40 p-4" aria-live="polite">
      <p className="text-sm text-muted-foreground">“{answer.question}”</p>
      <p className="text-sm leading-relaxed">{answer.answer}</p>
      <Sources sources={answer.sources} />
      {answer.askSeller && (
        <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">The Seller can answer this. Your question goes in the message box.</p>
          <AskSellerButton auctionId={answer.auctionId} sellerId={sellerId} draft={answer.question} variant="default" />
        </div>
      )}
      {answer.outcome !== "OFF_TOPIC" && (
        <p className="text-xs text-muted-foreground">
          AI answer from the Auction's details and photos only. Check anything important with the Seller before you bid.
        </p>
      )}
    </section>
  );
}

/**
 * "Ask about this car" (spec 5.5) for an Auction page. Self-contained: give it the Auction's id. Answers
 * come only from the Auction's data and photos and name their sources; when they can't answer, it offers
 * "Ask the Seller" with the question pre-filled. Hidden while the AI feature is unavailable, for the
 * Seller, and once a request says AI is down. Signed-out visitors are sent to log in first.
 */
export function AskAboutThisCar({ auctionId, className }: { auctionId: string; className?: string }) {
  const available = useAiFeatureAvailable("ASK_ABOUT_CAR");
  const auction = useAuction(auctionId);
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const ask = useAskAboutAuction(auctionId);
  const [question, setQuestion] = useState("");
  const inputId = useId();
  const hintId = useId();

  const sellerId = auction.data?.seller.id;
  const isSeller = session.status === "signed-in" && session.user.id === sellerId;
  if (!available || !sellerId || isSeller || isAiUnavailableError(ask.error)) return null;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || ask.isPending || session.status === "loading") return;
    if (session.status === "signed-out") {
      void navigate(loginPath(location.pathname + location.search));
      return;
    }
    ask.mutate(trimmed, { onSuccess: () => setQuestion("") });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) submit(event);
  }

  const quota =
    ask.error instanceof ApiError && ask.error.code === AiErrorCode.QuotaExceeded
      ? (ask.error.details as AiQuotaExceededDetails | undefined)
      : undefined;

  return (
    <section aria-labelledby={`${inputId}-heading`} className={cn("flex flex-col gap-3 rounded-xl border bg-card p-5", className)}>
      <h2 id={`${inputId}-heading`} className="flex items-center gap-1.5 text-lg font-semibold">
        <Sparkles className="size-4 text-brand-ink" aria-hidden />
        Ask about this car
      </h2>
      <form onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor={inputId} className="sr-only">
          Your question
        </label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <textarea
            id={inputId}
            rows={2}
            maxLength={MAX_AUCTION_QUESTION_LENGTH}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={`e.g. ${EXAMPLES[0]}`}
            aria-describedby={hintId}
            className="min-h-11 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm"
          />
          <Button type="submit" size="lg" disabled={ask.isPending || !question.trim()}>
            {ask.isPending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
            {ask.isPending ? "Checking…" : "Ask"}
          </Button>
        </div>
        <p id={hintId} className="text-xs text-muted-foreground">
          Answers come only from this Auction's details and photos. Each question uses one AI request.
        </p>
      </form>
      {ask.error && (
        <Alert variant="destructive" role="alert">
          {ask.error.message}
          {quota && (
            <>
              {" "}
              <Link to={quota.upgradePath} className="font-medium underline">
                See Plans
              </Link>
            </>
          )}
        </Alert>
      )}
      {ask.data && <Answer answer={ask.data} sellerId={sellerId} />}
    </section>
  );
}
