import type { LoginRequest, RegisterRequest, ResetPasswordRequest } from "@cardealer/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clearSession, setSession } from "@/auth/session";
import { accountKeys } from "./account";
import { api, ApiError, unwrap } from "./client";

export const authKeys = {
  verifyEmail: (token: string) => ["auth", "verify-email", token] as const,
  signInMethods: ["auth", "sign-in-methods"] as const,
};

export function useRegister() {
  return useMutation({
    mutationFn: (body: RegisterRequest) => unwrap(api.POST("/api/v1/auth/register", { body })),
  });
}

export function useResendVerification() {
  return useMutation({
    mutationFn: (email: string) => unwrap(api.POST("/api/v1/auth/resend-verification", { body: { email } })),
  });
}

/**
 * Uses a verification token once. A query rather than a mutation so it runs on page load exactly
 * once per token (StrictMode remounts and re-renders share the cached result).
 */
export function useVerifyEmail(token: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: authKeys.verifyEmail(token),
    queryFn: async () => {
      const result = await unwrap(api.POST("/api/v1/auth/verify-email", { body: { token } }));
      // A signed-in user's verified flag (and the site-wide banner) catches up straight away.
      void queryClient.invalidateQueries({ queryKey: accountKeys.profile });
      return result;
    },
    enabled: token.length > 0,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** Logs in. On success the session is stored, cached data is refetched as the user, and guards redirect. */
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginRequest) => unwrap(api.POST("/api/v1/auth/login", { body })),
    onSuccess: (session) => {
      setSession(session);
      void queryClient.resetQueries();
    },
  });
}

/** Sign-in options besides email and password (Google's client id, or null when Google is off). */
export function useAvailableSignInMethods() {
  return useQuery({
    queryKey: authKeys.signInMethods,
    queryFn: () => unwrap(api.GET("/api/v1/auth/sign-in-methods")),
    staleTime: Infinity,
    retry: false,
  });
}

/** Signs in with the ID token Google Identity Services returned. On success, like `useLogin`. */
export function useGoogleSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (credential: string) => unwrap(api.POST("/api/v1/auth/google", { body: { credential } })),
    onSuccess: (session) => {
      setSession(session);
      void queryClient.resetQueries();
    },
  });
}

/** Emails a password reset link. The answer is the same whether or not the email has an account. */
export function useForgotPassword() {
  return useMutation({
    mutationFn: (email: string) => unwrap(api.POST("/api/v1/auth/forgot-password", { body: { email } })),
  });
}

/** Sets a new password with a reset link's token. The API signs the user in, like log in. */
export function useResetPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ResetPasswordRequest) => unwrap(api.POST("/api/v1/auth/reset-password", { body })),
    onSuccess: (session) => {
      setSession(session);
      void queryClient.resetQueries();
    },
  });
}

/**
 * Logs out this device (`everywhere: false`) or every device. The local session ends even if the
 * request fails, so the user is never stuck signed in.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ everywhere }: { everywhere: boolean }) =>
      unwrap(api.POST(everywhere ? "/api/v1/auth/logout-everywhere" : "/api/v1/auth/logout")).catch(() => undefined),
    onSettled: () => {
      clearSession();
      void queryClient.resetQueries();
    },
  });
}

/** A sentence for the user explaining why a request failed. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "RATE_LIMITED") {
      const seconds = (error.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds ?? 60;
      const minutes = Math.ceil(seconds / 60);
      return `Too many attempts. Please try again in ${minutes === 1 ? "a minute" : `${minutes} minutes`}.`;
    }
    if (error.status < 500) return error.message;
  }
  return "Something went wrong on our side. Please try again.";
}
