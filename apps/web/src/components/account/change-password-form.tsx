import { ChangePasswordRequestSchema, PASSWORD_MIN_LENGTH, PasswordErrorCode, type ChangePasswordRequest } from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { accountKeys, useChangePassword } from "@/api/account";
import { describeError } from "@/api/auth";
import { ApiError } from "@/api/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";

const fields = ["currentPassword", "newPassword"] as const;
const emptyForm: ChangePasswordRequest = { currentPassword: "", newPassword: "" };

/** Changes the password of a user who has one. Other devices are signed out; this one stays signed in. */
export function ChangePasswordForm() {
  const queryClient = useQueryClient();
  const change = useChangePassword();
  const form = useForm<ChangePasswordRequest>({
    resolver: zodResolver(ChangePasswordRequestSchema),
    mode: "onTouched",
    defaultValues: emptyForm,
  });
  const { errors, isDirty } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    change.mutate(values, {
      onSuccess: () => form.reset(emptyForm),
      onError: (error) => {
        if (!(error instanceof ApiError)) return;
        if (error.code === PasswordErrorCode.CurrentPasswordIncorrect) {
          form.setError("currentPassword", { message: error.message }, { shouldFocus: true });
        } else if (error.code === PasswordErrorCode.PasswordNotSet) {
          // The profile is out of date: refetching shows the right section.
          void queryClient.invalidateQueries({ queryKey: accountKeys.profile });
        } else if (Array.isArray(error.details)) {
          for (const issue of error.details as Array<{ path?: string; message?: string }>) {
            const field = fields.find((name) => name === issue.path);
            if (field) form.setError(field, { message: issue.message });
          }
        }
      },
    }),
  );

  const shownInline =
    change.error instanceof ApiError &&
    (change.error.code === "VALIDATION_FAILED" || change.error.code === PasswordErrorCode.CurrentPasswordIncorrect);

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <FormField id="change-currentPassword" label="Current password" error={errors.currentPassword?.message}>
        {(control) => <PasswordInput {...control} autoComplete="current-password" {...form.register("currentPassword")} />}
      </FormField>
      <FormField
        id="change-newPassword"
        label="New password"
        hint={`At least ${PASSWORD_MIN_LENGTH} characters. A short phrase is easy to remember.`}
        error={errors.newPassword?.message}
      >
        {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("newPassword")} />}
      </FormField>

      <div aria-live="polite" className="empty:hidden">
        {change.isSuccess && !isDirty && (
          <Alert role="status">Your password has been changed. Any other device that was signed in has been signed out.</Alert>
        )}
        {change.isError && !shownInline && (
          <Alert role="alert" variant="destructive">
            {describeError(change.error)}
          </Alert>
        )}
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={change.isPending}>
          {change.isPending ? "Changing…" : "Change password"}
        </Button>
      </div>
    </form>
  );
}
