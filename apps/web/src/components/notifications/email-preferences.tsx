import type { NotificationType } from "@cardealer/contracts";
import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { describeError } from "@/api/auth";
import { useNotificationPreferences, useUpdateNotificationPreferences } from "@/api/notifications";
import { Alert } from "@/components/ui/alert";

/** What each notification type is called in settings. */
export const notificationTypeLabels: Record<NotificationType, string> = {
  OUTBID: "You were outbid",
  WATCHED_AUCTION_ENDING: "A watched Auction ends in 1 hour",
  WATCHED_AUCTION_CLOSED: "A watched Auction closed",
  AUCTION_WON: "You won an Auction",
  AUCTION_CLOSED: "Your Auction sold or went Unsold",
  NEW_MESSAGE: "New messages",
  SALE_UPDATE: "A Sale changed or needs your action",
  RATING_RECEIVED: "Someone rated you",
  AUCTION_REMOVED: "CarDealer removed an Auction you sell or bid on",
  BIDS_VOIDED: "Bids on an Auction you sell or bid on were voided",
  PLAN_EXPIRING: "Your paid Plan ends in 3 days",
  PLAN_LAPSED: "Your paid Plan has ended",
};

/** One switch per notification type: whether it is also emailed. Saved as soon as it changes. */
export function EmailPreferences() {
  const preferences = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  // Switches move at once; the saved value takes over when the request settles (moving back on failure).
  const [pending, setPending] = useState<Partial<Record<NotificationType, boolean>>>({});
  const change = (type: NotificationType, email: boolean) => {
    setPending((current) => ({ ...current, [type]: email }));
    update.mutate([{ type, email }], {
      onSettled: () =>
        setPending((current) => {
          const { [type]: _settled, ...rest } = current;
          return rest;
        }),
    });
  };

  if (preferences.isPending) {
    return (
      <div className="grid place-items-center py-6 text-muted-foreground" role="status" aria-label="Loading your email settings">
        <LoaderCircle className="size-5 animate-spin" aria-hidden />
      </div>
    );
  }
  if (preferences.isError) {
    return (
      <Alert role="alert" variant="destructive">
        We couldn't load your email settings. {describeError(preferences.error)}
      </Alert>
    );
  }
  return (
    <div className="grid gap-3">
      <ul className="grid gap-2" aria-label="Email notifications">
        {preferences.data.map(({ type, email }) => (
          <li key={type}>
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm">
              <span className="font-medium">{notificationTypeLabels[type]}</span>
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={pending[type] ?? email}
                onChange={(event) => change(type, event.target.checked)}
              />
            </label>
          </li>
        ))}
      </ul>
      {update.isError && (
        <Alert role="alert" variant="destructive">
          We couldn't save that change. {describeError(update.error)}
        </Alert>
      )}
    </div>
  );
}
