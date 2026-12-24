import {
  AiErrorCode,
  FuelTypeSchema,
  MAX_PHOTOS_PER_SUGGESTION,
  SUGGESTED_FIELDS,
  TransmissionSchema,
  type AiQuotaExceededDetails,
  type ListingSuggestions,
  type ListingSuggestionsRequest,
  type SuggestedField,
  type SuggestionConfidence,
} from "@cardealer/contracts";
import { Check, CircleHelp, LoaderCircle, Sparkles, X } from "lucide-react";
import { useId, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Link } from "react-router";
import { isAiUnavailableError, useAiFeatureAvailable } from "@/api/ai";
import { ApiError } from "@/api/client";
import { useSuggestListing } from "@/api/listing-assistant";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { parseWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import { bodyTypeLabel } from "@/lib/vehicle-labels";
import type { AuctionFormValues, DraftPhoto } from "./auction-form";

/** How each suggested field is named, as on the Vehicle details step. */
const FIELD_LABELS: Record<SuggestedField, string> = {
  make: "Make",
  model: "Model",
  year: "Year",
  bodyType: "Body type",
  colour: "Exterior colour",
  conditionNotes: "Condition notes",
  description: "Description",
};

const CONFIDENCE_LABELS: Record<SuggestionConfidence, string> = {
  HIGH: "High confidence",
  MEDIUM: "Medium confidence",
  LOW: "Low confidence",
};

type Suggestions = ListingSuggestions["suggestions"];
type VehicleValues = AuctionFormValues["vehicle"];

/** What the Seller already entered on the Vehicle step, so the drafted description agrees with it. */
function knownDetails(vehicle: VehicleValues): NonNullable<ListingSuggestionsRequest["known"]> {
  const year = parseWhole(vehicle.year);
  const mileageKm = parseWhole(vehicle.mileageKm);
  const transmission = TransmissionSchema.safeParse(vehicle.transmission);
  const fuelType = FuelTypeSchema.safeParse(vehicle.fuelType);
  return {
    ...(vehicle.make.trim() ? { make: vehicle.make.trim().slice(0, 60) } : {}),
    ...(vehicle.model.trim() ? { model: vehicle.model.trim().slice(0, 60) } : {}),
    ...(year !== null && year >= 1950 && year <= 2100 ? { year } : {}),
    ...(mileageKm !== null && mileageKm <= 2_000_000 ? { mileageKm } : {}),
    ...(transmission.success ? { transmission: transmission.data } : {}),
    ...(fuelType.success ? { fuelType: fuelType.data } : {}),
  };
}

/** The suggested value as the Seller reads it. */
function shownValue(field: SuggestedField, suggestions: Suggestions): string | null {
  if (field === "year") {
    const range = suggestions.year.value;
    if (!range) return null;
    return range.from === range.to ? String(range.from) : `${range.from}–${range.to}`;
  }
  if (field === "bodyType") return suggestions.bodyType.value && bodyTypeLabel(suggestions.bodyType.value);
  return suggestions[field].value;
}

function ConfidenceChip({ confidence }: { confidence: SuggestionConfidence }) {
  return (
    <span
      className={cn(
        "rounded-full border px-2 py-0.5 text-xs font-medium",
        confidence === "HIGH" && "border-brand-ink/30 text-brand-ink",
        confidence === "MEDIUM" && "text-foreground",
        confidence === "LOW" && "border-destructive/40 text-destructive",
      )}
    >
      {CONFIDENCE_LABELS[confidence]}
    </span>
  );
}

/**
 * One Suggestion, accepted or dismissed on its own. A field the Seller already filled in is never
 * replaced: its Suggestion is shown for reference only.
 */
function SuggestionRow({
  field,
  suggestions,
  filled,
  accepted,
  onAccept,
  onDismiss,
}: {
  field: SuggestedField;
  suggestions: Suggestions;
  filled: boolean;
  /** The value the Seller accepted, once they have. */
  accepted: string | undefined;
  onAccept: (value: string) => void;
  onDismiss: () => void;
}) {
  const label = FIELD_LABELS[field];
  const suggestion = suggestions[field];
  // A year picked from a range shows as that year once accepted.
  const value = field === "year" && accepted !== undefined ? accepted : shownValue(field, suggestions);
  const range = field === "year" ? suggestions.year.value : null;
  const years = range ? Array.from({ length: range.to - range.from + 1 }, (_, i) => range.from + i) : [];
  const headingId = useId();

  const accept = () => {
    if (field === "year" || value === null) return;
    onAccept(field === "bodyType" ? (suggestions.bodyType.value as string) : value);
  };

  return (
    <li aria-labelledby={headingId} className="flex flex-col gap-2 rounded-lg border bg-background p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={headingId} className="text-sm font-medium">
          {label}
        </p>
        {suggestion.confidence && accepted === undefined && <ConfidenceChip confidence={suggestion.confidence} />}
      </div>

      {value === null ? (
        <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
          <CircleHelp className="mt-0.5 size-4 shrink-0" aria-hidden />
          {suggestion.uncertainty}
        </p>
      ) : (
        <>
          <p className={cn("text-sm whitespace-pre-line", field === "description" ? "leading-relaxed" : "font-semibold")}>{value}</p>
          {suggestion.uncertainty && accepted === undefined && <p className="text-xs text-muted-foreground">{suggestion.uncertainty}</p>}
        </>
      )}

      {accepted !== undefined ? (
        <p className="flex items-center gap-1.5 text-sm font-medium text-brand-ink">
          <Check className="size-4" aria-hidden />
          Added to your listing
        </p>
      ) : value !== null && filled ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">You've already filled this in, so your entry stays as it is.</p>
          <Button type="button" variant="ghost" size="sm" onClick={onDismiss} aria-label={`Dismiss the ${label.toLowerCase()} suggestion`}>
            <X aria-hidden /> Dismiss
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {value !== null && field !== "year" && (
            <Button type="button" size="sm" onClick={accept} aria-label={`Accept the ${label.toLowerCase()} suggestion`}>
              <Check aria-hidden /> Accept
            </Button>
          )}
          {years.length === 1 && (
            <Button type="button" size="sm" onClick={() => onAccept(String(years[0]))} aria-label="Accept the year suggestion">
              <Check aria-hidden /> Accept
            </Button>
          )}
          {years.length > 1 && (
            <div role="group" aria-label="Choose the year" className="flex flex-wrap gap-1.5">
              {years.map((year) => (
                <Button key={year} type="button" size="sm" variant="outline" onClick={() => onAccept(String(year))}>
                  Use {year}
                </Button>
              ))}
            </div>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={onDismiss} aria-label={`Dismiss the ${label.toLowerCase()} suggestion`}>
            <X aria-hidden /> Dismiss
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * The listing assistant (spec 5.2) in the create-Auction wizard, under the uploaded photos (the first
 * step). The Seller asks for Suggestions from `photos`; each field comes with a confidence (or says what
 * the photos don't show) and is accepted or dismissed on its own. Accepting writes the value into the
 * Vehicle details step with `setValue(..., { shouldDirty: true })`, so the draft keeps it. A field the
 * Seller has already filled in is never overwritten: it can't be accepted while it holds a value.
 * Hidden while LISTING_ASSISTANT is unavailable and after an AI-unavailable error.
 */
export function ListingAssistantSlot({ photos }: { photos: DraftPhoto[] }) {
  const available = useAiFeatureAvailable("LISTING_ASSISTANT");
  const form = useFormContext<AuctionFormValues>();
  const vehicle = useWatch({ control: form.control, name: "vehicle" });
  const suggest = useSuggestListing();
  const [accepted, setAccepted] = useState<ReadonlyMap<SuggestedField, string>>(new Map());
  const [dismissed, setDismissed] = useState<ReadonlySet<SuggestedField>>(new Set());
  const headingId = useId();

  if (!available || photos.length === 0 || isAiUnavailableError(suggest.error)) return null;

  const ask = () => {
    suggest.mutate(
      { photoIds: photos.map((photo) => photo.id), known: knownDetails(form.getValues("vehicle")) },
      {
        onSuccess: () => {
          setAccepted(new Map());
          setDismissed(new Set());
        },
      },
    );
  };

  const accept = (field: SuggestedField, value: string) => {
    // Never overwrite: the Seller may have typed into the field since the Suggestions arrived.
    const current = form.getValues(`vehicle.${field}`);
    if (current.trim() !== "") return;
    form.setValue(`vehicle.${field}`, value as never, { shouldDirty: true, shouldValidate: true });
    setAccepted((map) => new Map(map).set(field, value));
  };

  const quota =
    suggest.error instanceof ApiError && suggest.error.code === AiErrorCode.QuotaExceeded
      ? (suggest.error.details as AiQuotaExceededDetails | undefined)
      : undefined;
  const suggestions = suggest.data?.suggestions;
  const shown = SUGGESTED_FIELDS.filter((field) => !dismissed.has(field));
  const used = suggest.data?.photosUsed;

  return (
    <section aria-labelledby={headingId} className="grid gap-4 rounded-xl border bg-card p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id={headingId} className="flex items-center gap-1.5 text-lg font-semibold">
            <Sparkles className="size-4 text-brand-ink" aria-hidden />
            Listing assistant
          </h2>
          <p className="text-sm text-muted-foreground">
            Get suggestions for the make, model, year, body type, colour, condition and a description from your photos
            {photos.length > MAX_PHOTOS_PER_SUGGESTION ? ` (the first ${MAX_PHOTOS_PER_SUGGESTION})` : ""}. Nothing
            changes until you accept a suggestion. Uses one AI request.
          </p>
        </div>
        <Button type="button" variant={suggestions ? "outline" : "default"} onClick={ask} disabled={suggest.isPending} className="shrink-0">
          {suggest.isPending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
          {suggest.isPending ? "Looking at your photos…" : suggestions ? "Suggest again" : "Suggest details"}
        </Button>
      </div>

      {suggest.error && (
        <Alert variant="destructive" role="alert">
          {suggest.error.message}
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

      <div aria-live="polite" className="grid gap-3">
        {suggestions && !suggest.isPending && (
          <>
            <p className="text-sm text-muted-foreground">
              From {used === 1 ? "1 photo" : `${used} photos`}. AI suggestions can be wrong: check each one against the car
              before you accept it. Accepted details appear on the Vehicle details step, where you can still change them.
            </p>
            {shown.length > 0 ? (
              <ul aria-label="Suggestions" className="grid gap-2">
                {shown.map((field) => (
                  <SuggestionRow
                    key={field}
                    field={field}
                    suggestions={suggestions}
                    filled={vehicle[field].trim() !== ""}
                    accepted={accepted.get(field)}
                    onAccept={(value) => accept(field, value)}
                    onDismiss={() => setDismissed((set) => new Set(set).add(field))}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">All suggestions dismissed.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
