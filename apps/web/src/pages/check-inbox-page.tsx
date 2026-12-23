import { MailCheck } from "lucide-react";
import { Link, useLocation } from "react-router";
import { AuthCard } from "@/components/auth/auth-card";
import { ResendVerificationForm } from "@/components/auth/resend-verification-form";

/** Shown after signing up. The address arrives in router state; without it, the resend form asks for it. */
export function CheckInboxPage() {
  const email = (useLocation().state as { email?: string } | null)?.email;

  return (
    <AuthCard title="Check your inbox" icon={<MailCheck className="size-6" aria-hidden />}>
      <p className="text-muted-foreground">
        {email ? (
          <>
            We've sent an email to <strong className="break-all text-foreground">{email}</strong>.
          </>
        ) : (
          "We've sent you an email."
        )}{" "}
        Open the link in it to verify your address. The link works for 24 hours.
      </p>
      <p className="text-sm text-muted-foreground">Can't find it? Check your spam folder, or send it again.</p>
      <ResendVerificationForm email={email} buttonLabel="Resend email" />
      <p className="text-center text-sm text-muted-foreground">
        Wrong address?{" "}
        <Link to="/signup" className="font-medium text-brand-ink hover:underline">
          Sign up again
        </Link>
      </p>
    </AuthCard>
  );
}
