import { MailCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { AuthCard } from "@/components/auth/auth-card";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { Button } from "@/components/ui/button";

/** `/forgot-password`: asks for an email and sends a reset link. Never says whether the email has an account. */
export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string>();

  if (sentTo) {
    return (
      <AuthCard title="Check your inbox" icon={<MailCheck className="size-6" aria-hidden />}>
        <p className="text-muted-foreground">
          If <strong className="break-all text-foreground">{sentTo}</strong> has a CarDealer account, we've sent it a link to
          choose a new password. The link works once and expires in 30 minutes.
        </p>
        <p className="text-sm text-muted-foreground">Nothing arrived? Check your spam folder, or try again.</p>
        <Button variant="outline" onClick={() => setSentTo(undefined)}>
          Try again
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Reset your password">
      <p className="text-muted-foreground">Enter the email you signed up with and we'll send you a link to choose a new password.</p>
      <ForgotPasswordForm onSent={setSentTo} />
      <p className="text-center text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link to="/login" className="font-medium text-brand-ink hover:underline">
          Log in
        </Link>
      </p>
    </AuthCard>
  );
}
