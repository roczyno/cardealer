import { MailWarning } from "lucide-react";
import { ResendVerificationForm } from "@/components/auth/resend-verification-form";

/** Shown on the account page until the user is a Verified User, with a way to get a new link. */
export function VerificationBanner({ email }: { email: string }) {
  return (
    <section
      aria-labelledby="verify-banner-heading"
      className="grid gap-4 rounded-xl border border-accent/60 bg-accent/10 p-6 sm:grid-cols-[auto_1fr]"
    >
      <MailWarning className="size-6 text-accent-foreground" aria-hidden />
      <div className="grid gap-3">
        <h2 id="verify-banner-heading" className="font-semibold">
          Verify your email address
        </h2>
        <p className="text-sm text-muted-foreground">
          We sent a verification link to <strong className="break-all text-foreground">{email}</strong>. Until you open it,
          you can't bid on or sell cars. Links work for 24 hours.
        </p>
        <div className="sm:max-w-xs">
          <ResendVerificationForm email={email} buttonLabel="Send a new link" />
        </div>
      </div>
    </section>
  );
}
