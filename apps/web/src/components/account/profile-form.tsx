import { UpdateProfileRequestSchema, type Profile, type UpdateProfileRequest } from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useUpdateProfile } from "@/api/account";
import { describeError } from "@/api/auth";
import { ApiError } from "@/api/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { formatPhone } from "@/lib/phone";

const fields = ["firstName", "lastName", "phone"] as const;

const formValues = (profile: Profile): UpdateProfileRequest => ({
  firstName: profile.firstName,
  lastName: profile.lastName,
  phone: formatPhone(profile.phone),
});

/** Edits the user's names and phone. Email and role are shown elsewhere and can't be changed. */
export function ProfileForm({ profile }: { profile: Profile }) {
  const update = useUpdateProfile();
  const form = useForm<UpdateProfileRequest>({
    // The same schema the API validates with, so the rules (including the phone format) match exactly.
    resolver: zodResolver(UpdateProfileRequestSchema),
    mode: "onTouched",
    defaultValues: formValues(profile),
  });
  const { errors, isDirty } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    update.mutate(values, {
      onSuccess: (saved) => form.reset(formValues(saved)),
      onError: (error) => {
        if (error instanceof ApiError && Array.isArray(error.details)) {
          for (const issue of error.details as Array<{ path?: string; message?: string }>) {
            const field = fields.find((name) => name === issue.path);
            if (field) form.setError(field, { message: issue.message });
          }
        }
      },
    }),
  );

  const validationFailed = update.error instanceof ApiError && update.error.code === "VALIDATION_FAILED";

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="profile-firstName" label="First name" error={errors.firstName?.message}>
          {(control) => <Input {...control} autoComplete="given-name" {...form.register("firstName")} />}
        </FormField>
        <FormField id="profile-lastName" label="Last name" error={errors.lastName?.message}>
          {(control) => <Input {...control} autoComplete="family-name" {...form.register("lastName")} />}
        </FormField>
      </div>
      <FormField
        id="profile-phone"
        label="Phone (optional)"
        hint="A Ghana number, e.g. 024 123 4567. Only the other party of a Sale sees it."
        error={errors.phone?.message}
      >
        {(control) => (
          <Input {...control} type="tel" inputMode="tel" autoComplete="tel" placeholder="024 123 4567" {...form.register("phone")} />
        )}
      </FormField>

      <div aria-live="polite" className="empty:hidden">
        {update.isSuccess && !isDirty && <Alert role="status">Your profile has been saved.</Alert>}
        {update.isError && !validationFailed && (
          <Alert role="alert" variant="destructive">
            {describeError(update.error)}
          </Alert>
        )}
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={update.isPending || !isDirty}>
          {update.isPending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
