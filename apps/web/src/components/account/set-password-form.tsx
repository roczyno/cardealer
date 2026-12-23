import { SetPasswordRequestSchema, type SetPasswordRequest } from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useSetPassword } from "@/api/account";
import { describeError } from "@/api/auth";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

/**
 * For Google-only users: adds a password, so they can also log in with their email. Once saved the
 * profile lists PASSWORD and the account page stops showing this form.
 */
export function SetPasswordForm({ email }: { email: string }) {
  const setPassword = useSetPassword();
  const form = useForm<SetPasswordRequest>({
    resolver: zodResolver(SetPasswordRequestSchema),
    mode: "onTouched",
    defaultValues: { password: "" },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => setPassword.mutate(values));

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        You sign in with Google. Add a password to also log in with {email}.
      </p>
      {/* Lets password managers save the new password against the right account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <FormField id="set-password" label="New password" hint="At least 10 characters." error={errors.password?.message}>
        {(control) => <Input {...control} type="password" autoComplete="new-password" {...form.register("password")} />}
      </FormField>

      <div aria-live="polite" className="empty:hidden">
        {setPassword.isError && (
          <Alert role="alert" variant="destructive">
            {describeError(setPassword.error)}
          </Alert>
        )}
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={setPassword.isPending}>
          {setPassword.isPending ? "Saving…" : "Set password"}
        </Button>
      </div>
    </form>
  );
}
