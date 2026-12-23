import type { RegisterRequest } from "@cardealer/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, ApiError, unwrap } from "./client";

export const authKeys = {
  verifyEmail: (token: string) => ["auth", "verify-email", token] as const,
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
  return useQuery({
    queryKey: authKeys.verifyEmail(token),
    queryFn: () => unwrap(api.POST("/api/v1/auth/verify-email", { body: { token } })),
    enabled: token.length > 0,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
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
