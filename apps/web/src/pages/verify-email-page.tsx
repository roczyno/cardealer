import { VerificationErrorCode } from "@cardealer/contracts";
import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { describeError, useVerifyEmail } from "@/api/auth";
import { ApiError } from "@/api/client";
import { AuthCard } from "@/components/auth/auth-card";
import { ResendVerificationForm } from "@/components/auth/resend-verification-form";
import { Button } from "@/components/ui/button";

const failures: Record<VerificationErrorCode, { title: string; text: string; offerLogIn?: boolean }> = {
  [VerificationErrorCode.TokenInvalid]: {
    title: "This link isn't valid",
    text: "It may have been cut short when it was copied. Enter your email and we'll send you a new one.",
  },
  [VerificationErrorCode.TokenExpired]: {
    title: "This link has expired",
    text: "Verification links work for 24 hours. Enter your email and we'll send you a new one.",
  },
  [VerificationErrorCode.TokenUsed]: {
    title: "This link has already been used",
    text: "If you've verified your email, you can log in. Otherwise, request a new link.",
    offerLogIn: true,
  },
  [VerificationErrorCode.TokenSuperseded]: {
    title: "This link has been replaced",
    text: "We sent you a newer link. Use the most recent email from us, or request a new link. Already verified? Log in.",
    offerLogIn: true,
  },
};

const isVerificationCode = (code: string): code is VerificationErrorCode => code in failures;

const failureIcon = <CircleAlert className="size-6" aria-hidden />;

/** Opened from the link in a verification email: `/verify-email?token=...`. Handles every outcome. */
export function VerifyEmailPage() {
  const token = useSearchParams()[0].get("token") ?? "";
  const verification = useVerifyEmail(token);

  if (token && verification.isPending) {
    return (
      <AuthCard title="Verifying your email…" icon={<LoaderCircle className="size-6 animate-spin" aria-hidden />}>
        <p className="text-muted-foreground">This only takes a moment.</p>
      </AuthCard>
    );
  }

  if (verification.isSuccess) {
    return (
      <AuthCard title="Email verified" icon={<CircleCheck className="size-6" aria-hidden />}>
        <p className="text-muted-foreground">
          You're all set, <strong className="break-all text-foreground">{verification.data.email}</strong>. Log in to start
          bidding and selling.
        </p>
        <Button asChild size="lg">
          <Link to="/login">Log in</Link>
        </Button>
      </AuthCard>
    );
  }

  const error = verification.error;
  const code = !token ? VerificationErrorCode.TokenInvalid : error instanceof ApiError ? error.code : undefined;
  if (code === undefined || !isVerificationCode(code)) {
    return (
      <AuthCard title="We couldn't verify your email" icon={failureIcon}>
        <p className="text-muted-foreground">{describeError(error)}</p>
        <Button onClick={() => void verification.refetch()}>Try again</Button>
      </AuthCard>
    );
  }

  const failure = failures[code];
  return (
    <AuthCard title={failure.title} icon={failureIcon}>
      <p className="text-muted-foreground">{failure.text}</p>
      {failure.offerLogIn && (
        <Button asChild variant="outline">
          <Link to="/login">Log in</Link>
        </Button>
      )}
      <ResendVerificationForm />
    </AuthCard>
  );
}
