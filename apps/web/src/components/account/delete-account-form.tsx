import { AccountErrorCode, type AccountDeletionBlocker, type Profile } from "@cardealer/contracts";
import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useDeleteAccount } from "@/api/account";
import { describeError } from "@/api/auth";
import { ApiError } from "@/api/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";

/** What a Google-only user types to confirm, since they have no password to give. */
const CONFIRMATION_WORD = "DELETE";

const blockerText: Record<AccountDeletionBlocker["kind"], string> = {
  SELLING: "You are selling it. Close it before the first Bid, or wait for it to end.",
  LEADING_BID: "You hold the Current Bid. Bids are binding: wait for the Auction to end.",
  PENDING_SALE: "Its Sale is still Pending. Confirm it, or mark it Fell Through.",
};

function blockerLink(blocker: AccountDeletionBlocker) {
  return blocker.saleId ? `/sales/${blocker.saleId}` : `/auctions/${blocker.auctionId}`;
}

function Blockers({ blockers }: { blockers: AccountDeletionBlocker[] }) {
  return (
    <Alert role="alert" variant="destructive" className="grid gap-2">
      <p>Settle these first, then try again:</p>
      <ul className="grid list-disc gap-1 pl-5">
        {blockers.map((blocker) => (
          <li key={`${blocker.kind}-${blocker.auctionId}`}>
            <Link to={blockerLink(blocker)} className="font-medium underline underline-offset-2">
              {blocker.title}
            </Link>
            : {blockerText[blocker.kind]}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

/**
 * Deleting the account. Users with a password confirm with it; Google-only users type DELETE. Afterwards
 * the app reloads signed out, on the home page with a notice.
 */
export function DeleteAccountForm({ profile }: { profile: Profile }) {
  const hasPassword = profile.signInMethods.includes("PASSWORD");
  const remove = useDeleteAccount();
  const [confirmation, setConfirmation] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const fieldId = useId();

  const blockers =
    remove.error instanceof ApiError && remove.error.code === AccountErrorCode.AccountHasOpenCommitments
      ? ((remove.error.details as { blockers?: AccountDeletionBlocker[] } | undefined)?.blockers ?? [])
      : null;
  const wrongPassword = remove.error instanceof ApiError && remove.error.code === AccountErrorCode.PasswordIncorrect;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (hasPassword && !confirmation) return setFieldError("Enter your password");
    if (!hasPassword && confirmation.trim() !== CONFIRMATION_WORD) return setFieldError(`Type ${CONFIRMATION_WORD} to confirm`);
    setFieldError(undefined);
    remove.mutate(hasPassword ? { currentPassword: confirmation } : {}, {
      // A full reload: nothing of the old session (memory, caches, sockets) survives.
      onSuccess: () => window.location.replace("/?account=deleted"),
    });
  };

  const error = fieldError ?? (wrongPassword ? remove.error?.message : undefined);

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
        <li>Your name, email, phone number and sign-in methods are removed, and you are signed out everywhere.</li>
        <li>Your Bids, Sales, Ratings and messages stay, shown as “Deleted user”, so other people’s history is intact.</li>
        <li>This can’t be undone. You can sign up again later with the same email, as a new account.</li>
      </ul>
      <FormField
        id={fieldId}
        label={hasPassword ? "Your password" : `Type ${CONFIRMATION_WORD} to confirm`}
        error={error}
      >
        {(control) =>
          hasPassword ? (
            <PasswordInput
              {...control}
              autoComplete="current-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          ) : (
            <Input {...control} autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          )
        }
      </FormField>

      <div aria-live="polite" className="empty:hidden">
        {blockers && <Blockers blockers={blockers} />}
        {remove.isError && !blockers && !wrongPassword && (
          <Alert role="alert" variant="destructive">
            {describeError(remove.error)}
          </Alert>
        )}
      </div>

      <div className="flex justify-end">
        <Button
          type="submit"
          variant="outline"
          className="border-destructive/50 text-destructive hover:bg-destructive/5"
          disabled={remove.isPending}
        >
          {remove.isPending ? "Deleting…" : "Delete my account"}
        </Button>
      </div>
    </form>
  );
}
