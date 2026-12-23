import { ForgotPasswordRequestSchema, type ForgotPasswordRequest } from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { describeError, useForgotPassword } from "@/api/auth";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

/**
 * Asks for an email and sends it a password reset link. With `onSent` the caller shows what happens
 * next; otherwise the API's answer appears under the form.
 */
export function ForgotPasswordForm({
  buttonLabel = "Send reset link",
  onSent,
}: {
  buttonLabel?: string;
  onSent?: (email: string) => void;
}) {
  const forgot = useForgotPassword();
  const form = useForm<ForgotPasswordRequest>({
    resolver: zodResolver(ForgotPasswordRequestSchema),
    mode: "onTouched",
    defaultValues: { email: "" },
  });

  const onSubmit = form.handleSubmit(({ email }) =>
    forgot.mutate(email, { onSuccess: () => onSent?.(email.trim()) }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <FormField id="forgot-email" label="Email" error={form.formState.errors.email?.message}>
        {(control) => <Input {...control} type="email" autoComplete="email" {...form.register("email")} />}
      </FormField>
      <Button type="submit" disabled={forgot.isPending}>
        {forgot.isPending ? "Sending…" : buttonLabel}
      </Button>
      <div aria-live="polite" className="empty:hidden">
        {forgot.isSuccess && !onSent && <Alert role="status">{forgot.data.message}</Alert>}
        {forgot.isError && (
          <Alert role="alert" variant="destructive">
            {describeError(forgot.error)}
          </Alert>
        )}
      </div>
    </form>
  );
}
