import { RATING_COMMENT_MAX_LENGTH, RateSaleRequestSchema, type Rating, type RateSaleRequest, type Sale } from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link } from "react-router";
import { describeError } from "@/api/auth";
import { useRateSale } from "@/api/ratings";
import { counterpartOf } from "@/components/sales/sale-status";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { RatingItem } from "./rating-item";
import { StarInput } from "./stars";

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function RateForm({ sale, mine, onDone }: { sale: Sale; mine: Rating | null; onDone: () => void }) {
  const rate = useRateSale(sale);
  const counterpart = counterpartOf(sale);
  const form = useForm<RateSaleRequest>({
    resolver: zodResolver(RateSaleRequestSchema),
    mode: "onTouched",
    defaultValues: mine ? { score: mine.score, comment: mine.comment } : { comment: "" },
  });
  const onSubmit = form.handleSubmit((values) => rate.mutate(values, { onSuccess: onDone }));
  const scoreError = form.formState.errors.score ? "Choose 1 to 5 stars" : undefined;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 rounded-lg border p-4" aria-label={`Rate ${counterpart.displayName}`}>
      <div className="grid gap-2">
        <p id="rating-score-label" className="text-sm font-medium">
          How was dealing with {counterpart.displayName}?
        </p>
        <Controller
          control={form.control}
          name="score"
          render={({ field }) => (
            <StarInput
              name="score"
              value={field.value}
              onChange={(score) => field.onChange(score)}
              invalid={Boolean(scoreError)}
              describedBy={scoreError ? "rating-score-error" : undefined}
              labelledBy="rating-score-label"
            />
          )}
        />
        {scoreError && (
          <p id="rating-score-error" className="text-sm text-destructive">
            {scoreError}
          </p>
        )}
      </div>
      <FormField
        id="rating-comment"
        label="Comment"
        hint={`Shown on ${counterpart.displayName}'s public profile. Up to ${RATING_COMMENT_MAX_LENGTH} characters.`}
        error={form.formState.errors.comment?.message}
      >
        {(control) => (
          <textarea
            {...control}
            rows={3}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive sm:text-sm"
            {...form.register("comment")}
          />
        )}
      </FormField>
      {rate.isError && (
        <Alert role="alert" variant="destructive">
          {describeError(rate.error)}
        </Alert>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {mine && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={rate.isPending}>
          {rate.isPending ? "Saving…" : mine ? "Save Rating" : "Submit Rating"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">You can change your Rating for 24 hours after you give it.</p>
    </form>
  );
}

/**
 * The Ratings section of a Completed Sale: rate the other party (within 30 days, editable for 24 hours),
 * and see their Rating of you.
 */
export function SaleRatings({ sale }: { sale: Sale }) {
  const [editing, setEditing] = useState(false);
  const counterpart = counterpartOf(sale);
  const { mine, theirs, canRate, closesAt } = sale.ratings;

  return (
    <div className="grid gap-6">
      <div className="grid gap-3" role="group" aria-label="Your Rating">
        <h3 className="text-sm font-semibold">Your Rating of {counterpart.displayName}</h3>
        {mine && !editing ? (
          <>
            <RatingItem rating={mine} />
            {canRate ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">You can edit it until {formatDateTime(mine.editableUntil)}.</p>
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  Edit your Rating
                </Button>
              </div>
            ) : null}
          </>
        ) : canRate ? (
          <RateForm sale={sale} mine={mine} onDone={() => setEditing(false)} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Ratings for this Sale closed{closesAt ? ` on ${formatDateTime(closesAt)}` : ""}.
          </p>
        )}
        {!mine && canRate && closesAt && (
          <p className="text-xs text-muted-foreground">You can rate until {formatDateTime(closesAt)}.</p>
        )}
      </div>
      <div className="grid gap-3" role="group" aria-label="Their Rating">
        <h3 className="text-sm font-semibold">{counterpart.displayName}'s Rating of you</h3>
        {theirs ? (
          <RatingItem rating={theirs} />
        ) : (
          <p className="text-sm text-muted-foreground">{counterpart.displayName} hasn't rated you yet.</p>
        )}
      </div>
      <Link to={`/users/${counterpart.id}`} className="text-sm underline underline-offset-4">
        See {counterpart.displayName}'s profile
      </Link>
    </div>
  );
}
