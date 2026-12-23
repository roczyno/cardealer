import { AiErrorCode, type AiQuotaExceededDetails, type PriceGuidance, type PriceGuidanceRequest } from "@cardealer/contracts";
import { Check, LoaderCircle, Sparkles } from "lucide-react";
import { useId, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Link } from "react-router";
import { isAiUnavailableError, useAiFeatureAvailable } from "@/api/ai";
import { ApiError } from "@/api/client";
import { usePriceGuidance } from "@/api/price-guidance";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatMileage, formatPesewas, parseWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AuctionFormValues } from "./auction-form";

type GuidanceVehicle = PriceGuidanceRequest["vehicle"];

const orNull = (text: string) => text.trim() || null;

/** What the Seller has described so far, as the request wants it; null until make, model, year and mileage are filled. */
function guidanceVehicle(vehicle: AuctionFormValues["vehicle"]): GuidanceVehicle | null {
  const year = parseWhole(vehicle.year);
  const mileageKm = parseWhole(vehicle.mileageKm);
  if (!vehicle.make.trim() || !vehicle.model.trim() || year === null || mileageKm === null) return null;
  const engineSizeCc = parseWhole(vehicle.engineSizeCc);
  return {
    make: vehicle.make.trim(),
    model: vehicle.model.trim(),
    year,
    mileageKm,
    engineSizeCc: vehicle.fuelType === "ELECTRIC" || engineSizeCc === null || engineSizeCc < 50 ? null : engineSizeCc,
    colour: orNull(vehicle.colour),
    transmission: vehicle.transmission || undefined,
    fuelType: vehicle.fuelType || undefined,
    bodyType: vehicle.bodyType || undefined,
    conditionIssues: vehicle.conditionIssues,
    conditionNotes: orNull(vehicle.conditionNotes),
    description: orNull(vehicle.description),
  };
}

const CONFIDENCE_LABELS = { LOW: "Low confidence", MEDIUM: "Medium confidence", HIGH: "High confidence" } as const;

function ConfidenceLabel({ guidance }: { guidance: PriceGuidance }) {
  const low = guidance.confidence === "LOW";
  return (
    <div
      role={low ? "note" : undefined}
      aria-label={CONFIDENCE_LABELS[guidance.confidence]}
      className={cn(
        "flex flex-col gap-1 rounded-lg border px-3 py-2 text-sm",
        low ? "border-amber-500/60 bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100" : "bg-secondary/40",
      )}
    >
      <span className={cn("w-fit rounded-full px-2 py-0.5 text-xs font-semibold", low ? "bg-amber-200/70" : "bg-secondary")}>
        {CONFIDENCE_LABELS[guidance.confidence]}
      </span>
      <p>{guidance.confidenceNote}</p>
    </div>
  );
}

function Suggestion({
  label,
  pesewas,
  accepted,
  onAccept,
}: {
  label: string;
  pesewas: number;
  accepted: boolean;
  onAccept: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2">
      <div>
        <p className="text-xs text-muted-foreground">Suggested {label}</p>
        <p className="text-lg font-semibold tabular-nums">{formatPesewas(pesewas)}</p>
      </div>
      <Button
        type="button"
        size="sm"
        variant={accepted ? "ghost" : "outline"}
        disabled={accepted}
        onClick={onAccept}
        aria-label={accepted ? `Suggested ${label} used` : `Use the suggested ${label}`}
      >
        {accepted ? <Check aria-hidden /> : null}
        {accepted ? "Used" : "Use"}
      </Button>
    </div>
  );
}

function Comparables({ guidance }: { guidance: PriceGuidance }) {
  if (guidance.comparables.length === 0) return null;
  const count = guidance.comparables.length;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">
        {count} comparable sale{count === 1 ? "" : "s"} (median {formatPesewas(guidance.estimate.comparablesMedian ?? 0)})
      </summary>
      <ul aria-label="Comparable sales" className="mt-2 grid gap-1">
        {guidance.comparables.map((sale) => (
          <li key={sale.auctionId} className="flex flex-wrap justify-between gap-x-3 text-muted-foreground">
            <Link to={`/auctions/${sale.auctionId}`} className="text-foreground underline-offset-2 hover:underline">
              {sale.year} · {formatMileage(sale.mileageKm)}
            </Link>
            <span>
              <span className="font-medium text-foreground tabular-nums">{formatPesewas(sale.price)}</span>
              {" · "}
              {new Date(sale.closedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Price guidance (spec 5.4) on the wizard's pricing step: suggests a Starting Bid and Buy Now Price for
 * the Vehicle described so far, from comparable sales and the model's estimate, with an honest
 * confidence label. Self-contained: reads the wizard's form through `useFormContext`. The prices are
 * Suggestions: a field changes only when the Seller presses "Use". Hidden while the AI feature is
 * unavailable, and once a request says AI is down.
 */
export function PriceGuidancePanel() {
  const available = useAiFeatureAvailable("PRICE_GUIDANCE");
  const form = useFormContext<AuctionFormValues>();
  const vehicleValues = useWatch({ control: form.control, name: "vehicle" });
  const startingBid = useWatch({ control: form.control, name: "startingBid" });
  const buyNowPrice = useWatch({ control: form.control, name: "buyNowPrice" });
  const guidance = usePriceGuidance();
  const [askedFor, setAskedFor] = useState<string | null>(null);
  const headingId = useId();

  if (!available || isAiUnavailableError(guidance.error)) return null;

  const vehicle = guidanceVehicle(vehicleValues);
  const key = vehicle && JSON.stringify(vehicle);
  const result = guidance.data;
  const stale = result !== undefined && askedFor !== key;

  function suggest() {
    if (!vehicle || guidance.isPending) return;
    setAskedFor(key);
    guidance.mutate(vehicle);
  }

  const accept = (field: "startingBid" | "buyNowPrice", pesewas: number) =>
    form.setValue(field, String(pesewas / 100), { shouldDirty: true, shouldValidate: true });
  const isUsed = (value: string, pesewas: number) => parseWhole(value) === pesewas / 100;

  const quota =
    guidance.error instanceof ApiError && guidance.error.code === AiErrorCode.QuotaExceeded
      ? (guidance.error.details as AiQuotaExceededDetails | undefined)
      : undefined;

  return (
    <section aria-labelledby={headingId} className="grid gap-3 rounded-lg border border-dashed p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 id={headingId} className="flex items-center gap-1.5 font-semibold">
            <Sparkles className="size-4 text-brand-ink" aria-hidden />
            Price guidance
          </h3>
          <p className="text-sm text-muted-foreground">
            {vehicle
              ? "Suggested prices from recent sales of similar cars and an AI estimate. Uses one AI request."
              : "Fill in the make, model, year and mileage first to get suggested prices."}
          </p>
        </div>
        <Button type="button" variant="outline" onClick={suggest} disabled={!vehicle || guidance.isPending}>
          {guidance.isPending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
          {guidance.isPending ? "Working it out…" : result ? "Suggest again" : "Suggest prices"}
        </Button>
      </div>

      {guidance.error && (
        <Alert variant="destructive" role="alert">
          {guidance.error.message}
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

      {result && !guidance.isPending && (
        <div className="grid gap-3" aria-live="polite">
          {stale && (
            <p className="text-sm text-muted-foreground">
              You've changed the Vehicle's details since: suggest again for prices that match them.
            </p>
          )}
          <ConfidenceLabel guidance={result} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Suggestion
              label="Starting Bid"
              pesewas={result.startingBid}
              accepted={isUsed(startingBid, result.startingBid)}
              onAccept={() => accept("startingBid", result.startingBid)}
            />
            <Suggestion
              label="Buy Now Price"
              pesewas={result.buyNowPrice}
              accepted={isUsed(buyNowPrice, result.buyNowPrice)}
              onAccept={() => accept("buyNowPrice", result.buyNowPrice)}
            />
          </div>
          <div className="grid gap-1 text-sm">
            <p>
              <span className="font-medium">Likely winning price: {formatPesewas(result.expectedPrice)}.</span>{" "}
              {result.reasoning}
            </p>
            <p className="text-xs text-muted-foreground">
              The Starting Bid is set below it to draw early Bids; the Buy Now Price above it, for a buyer who doesn't
              want to wait. These are suggestions: the prices are yours to choose.
            </p>
          </div>
          <Comparables guidance={result} />
        </div>
      )}
    </section>
  );
}
