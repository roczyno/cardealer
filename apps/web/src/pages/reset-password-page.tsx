import { PASSWORD_MIN_LENGTH, PasswordResetErrorCode, ResetPasswordRequestSchema, type ResetPasswordRequest } from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, CircleCheck } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router";
import { describeError, useResetPassword } from "@/api/auth";
import { ApiError } from "@/api/client";
import { AuthCard } from "@/components/auth/auth-card";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";

const failures: Record<PasswordResetErrorCode, { title: string; text: string }> = {
  [PasswordResetErrorCode.TokenInvalid]: {
    title: "This link isn't valid",
    text: "It may have been cut short when it was copied. Enter your email and we'll send you a new one.",
  },
  [PasswordResetErrorCode.TokenExpired]: {
    title: "This link has expired",
    text: "Reset links work for 30 minutes. Enter your email and we'll send you a new one.",
  },
  [PasswordResetErrorCode.TokenUsed]: {
    title: "This link has already been used",
    text: "Each reset link works once. If you've already chosen a new password, log in with it. Otherwise, request a new link.",
  },
  [PasswordResetErrorCode.TokenSuperseded]: {
    title: "This link has been replaced",
    text: "We sent you a newer link, or your password was already changed. Use the most recent email from us, or request a new link.",
  },
};

const isResetCode = (code: string): code is PasswordResetErrorCode => code in failures;

const NewPasswordSchema = ResetPasswordRequestSchema.pick({ password: true });
type NewPassword = Pick<ResetPasswordRequest, "password">;

function LinkFailure({ code }: { code: PasswordResetErrorCode }) {
  const failure = failures[code];
  return (
    <AuthCard title={failure.title} icon={<CircleAlert className="size-6" aria-hidden />}>
      <p className="text-muted-foreground">{failure.text}</p>
      <ForgotPasswordForm buttonLabel="Send a new link" />
      <p className="text-center text-sm text-muted-foreground">
        <Link to="/login" className="font-medium text-brand-ink hover:underline">
          Log in
        </Link>
      </p>
    </AuthCard>
  );
}

/** Opened from the link in a reset email: `/reset-password?token=...`. Signs the user in on success. */
export function ResetPasswordPage() {
  const token = useSearchParams()[0].get("token") ?? "";
  const reset = useResetPassword();
  const form = useForm<NewPassword>({
    resolver: zodResolver(NewPasswordSchema),
    mode: "onTouched",
    defaultValues: { password: "" },
  });

  if (!token) return <LinkFailure code={PasswordResetErrorCode.TokenInvalid} />;

  const errorCode = reset.error instanceof ApiError ? reset.error.code : undefined;
  if (errorCode && isResetCode(errorCode)) return <LinkFailure code={errorCode} />;

  if (reset.isSuccess) {
    return (
      <AuthCard title="Password changed" icon={<CircleCheck className="size-6" aria-hidden />}>
        <p className="text-muted-foreground">
          You're signed in with your new password. Any other device that was signed in has been signed out.
        </p>
        <Button asChild size="lg">
          <Link to="/">Continue</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/account">Your account</Link>
        </Button>
      </AuthCard>
    );
  }

  const onSubmit = form.handleSubmit(({ password }) =>
    reset.mutate(
      { token, password },
      {
        onError: (error) => {
          if (error instanceof ApiError && Array.isArray(error.details)) {
            for (const issue of error.details as Array<{ path?: string; message?: string }>) {
              if (issue.path === "password") form.setError("password", { message: issue.message });
            }
          }
        },
      },
    ),
  );

  const validationFailed = errorCode === "VALIDATION_FAILED";

  return (
    <AuthCard title="Choose a new password">
      <p className="text-muted-foreground">Choosing a new password signs you out on every other device.</p>
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <FormField
          id="reset-password"
          label="New password"
          hint={`At least ${PASSWORD_MIN_LENGTH} characters. A short phrase is easy to remember.`}
          error={form.formState.errors.password?.message}
        >
          {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("password")} />}
        </FormField>

        {reset.isError && !validationFailed && (
          <Alert role="alert" variant="destructive">
            {describeError(reset.error)}
          </Alert>
        )}

        <Button type="submit" size="lg" disabled={reset.isPending}>
          {reset.isPending ? "Saving…" : "Set new password"}
        </Button>
      </form>
    </AuthCard>
  );
}
