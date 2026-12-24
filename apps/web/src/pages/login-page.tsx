import { LoginRequestSchema, type LoginRequest } from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router";
import { describeError, useLogin } from "@/api/auth";
import { AuthCard } from "@/components/auth/auth-card";
import { GoogleSignIn } from "@/components/auth/google-sign-in";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

/** `/login?returnTo=/path`. Once signed in, the GuestOnly guard sends the user to the return path. */
export function LoginPage() {
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get("returnTo");
  const login = useLogin();
  const [showPassword, setShowPassword] = useState(false);
  const form = useForm<LoginRequest>({
    resolver: zodResolver(LoginRequestSchema),
    mode: "onTouched",
    defaultValues: { email: "", password: "" },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => login.mutate(values));

  return (
    <AuthCard title="Log in">
      {returnTo && <p className="text-muted-foreground">Log in to continue.</p>}
      <GoogleSignIn text="continue_with" />
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <FormField id="email" label="Email" error={errors.email?.message}>
          {(control) => <Input {...control} type="email" autoComplete="email" {...form.register("email")} />}
        </FormField>
        <FormField id="password" label="Password" error={errors.password?.message}>
          {(control) => (
            <div className="relative">
              <Input
                {...control}
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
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
        <Link to="/forgot-password" className="-mt-2 justify-self-end text-sm font-medium text-brand-ink hover:underline">
          Forgot your password?
        </Link>

        {login.isError && (
          <Alert role="alert" variant="destructive">
            {describeError(login.error)}
          </Alert>
        )}

        <Button type="submit" size="lg" disabled={login.isPending}>
          {login.isPending ? "Logging in…" : "Log in"}
        </Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        New to CarDealer?{" "}
        <Link to="/signup" className="font-medium text-brand-ink hover:underline">
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}
