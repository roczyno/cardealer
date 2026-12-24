import { ResendVerificationRequestSchema, type ResendVerificationRequest } from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { describeError, useResendVerification } from "@/api/auth";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

/**
 * Requests a new verification link. With a known `email` it is a single button;
 * otherwise it asks for the address first.
 */
export function ResendVerificationForm({ email, buttonLabel = "Send a new link" }: { email?: string; buttonLabel?: string }) {
  const resend = useResendVerification();
  const form = useForm<ResendVerificationRequest>({
    resolver: zodResolver(ResendVerificationRequestSchema),
    mode: "onTouched",
    defaultValues: { email: email ?? "" },
  });

  const onSubmit = form.handleSubmit(({ email: address }) => resend.mutate(address));

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      {!email && (
        <FormField id="resend-email" label="Email" error={form.formState.errors.email?.message}>
          {(control) => <Input {...control} type="email" autoComplete="email" {...form.register("email")} />}
        </FormField>
      )}
      <Button type="submit" variant={email ? "outline" : "default"} disabled={resend.isPending}>
        {resend.isPending ? "Sending…" : buttonLabel}
      </Button>
      <div aria-live="polite">
        {resend.isSuccess && <Alert role="status">{resend.data.message}</Alert>}
        {resend.isError && (
          <Alert role="alert" variant="destructive">
            {describeError(resend.error)}
          </Alert>
        )}
      </div>
    </form>
  );
}
