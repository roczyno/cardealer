import { PASSWORD_MIN_LENGTH, RegisterRequestSchema, type RegisterRequest } from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { describeError, useRegister } from "@/api/auth";
import { ApiError } from "@/api/client";
import { AuthCard } from "@/components/auth/auth-card";
import { GoogleSignIn } from "@/components/auth/google-sign-in";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

const fields = ["firstName", "lastName", "email", "password"] as const;

export function SignUpPage() {
  const navigate = useNavigate();
  const registerAccount = useRegister();
  const [showPassword, setShowPassword] = useState(false);
  const form = useForm<RegisterRequest>({
    // The same schema the API validates with, so the rules match exactly.
    resolver: zodResolver(RegisterRequestSchema),
    mode: "onTouched",
    defaultValues: { firstName: "", lastName: "", email: "", password: "" },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    registerAccount.mutate(values, {
      onSuccess: () => void navigate("/signup/check-inbox", { state: { email: values.email.trim() } }),
      onError: (error) => {
        // Show any field the API rejected next to that field.
        if (error instanceof ApiError && Array.isArray(error.details)) {
          for (const issue of error.details as Array<{ path?: string; message?: string }>) {
            const field = fields.find((name) => name === issue.path);
            if (field) form.setError(field, { message: issue.message });
          }
        }
      },
    }),
  );

  return (
    <AuthCard title="Create your account">
      <p className="text-muted-foreground">Sign up to bid on cars and sell your own.</p>
      <GoogleSignIn text="signup_with" />
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="firstName" label="First name" error={errors.firstName?.message}>
            {(control) => <Input {...control} autoComplete="given-name" {...form.register("firstName")} />}
          </FormField>
          <FormField id="lastName" label="Last name" error={errors.lastName?.message}>
            {(control) => <Input {...control} autoComplete="family-name" {...form.register("lastName")} />}
          </FormField>
        </div>
        <FormField id="email" label="Email" error={errors.email?.message}>
          {(control) => <Input {...control} type="email" autoComplete="email" {...form.register("email")} />}
        </FormField>
        <FormField
          id="password"
          label="Password"
          hint={`At least ${PASSWORD_MIN_LENGTH} characters. A short phrase is easy to remember.`}
          error={errors.password?.message}
        >
          {(control) => (
            <div className="relative">
              <Input
                {...control}
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                className="pr-11"
                {...form.register("password")}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute inset-y-0 right-0 h-10"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? <EyeOff /> : <Eye />}
              </Button>
            </div>
          )}
        </FormField>

        {registerAccount.isError && !(registerAccount.error instanceof ApiError && registerAccount.error.code === "VALIDATION_FAILED") && (
          <Alert role="alert" variant="destructive">
            {describeError(registerAccount.error)}
          </Alert>
        )}

        <Button type="submit" size="lg" disabled={registerAccount.isPending}>
          {registerAccount.isPending ? "Creating account…" : "Create account"}
        </Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link to="/login" className="font-medium text-brand-ink hover:underline">
          Log in
        </Link>
      </p>
    </AuthCard>
  );
}
