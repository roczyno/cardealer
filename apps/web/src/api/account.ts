import type { ChangePasswordRequest, DeleteAccountRequest, Profile, SetPasswordRequest, UpdateProfileRequest } from "@cardealer/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { updateSessionUser, useSession } from "@/auth/session";
import { api, unwrap } from "./client";

export const accountKeys = {
  profile: ["account", "profile"] as const,
};

/** Keeps the in-memory session (header name, verified flag) in step with the profile. */
function syncSession(profile: Profile): Profile {
  updateSessionUser({
    id: profile.id,
    firstName: profile.firstName,
    lastName: profile.lastName,
    verified: profile.verified,
  });
  return profile;
}

/**
 * The signed-in user's profile (`GET /me`). Only runs while signed in. Pass `refetchOnWindowFocus`
 * to notice changes made elsewhere, such as the email being verified in another tab.
 */
export function useProfile({ enabled = true, refetchOnWindowFocus = false } = {}) {
  const session = useSession();
  return useQuery({
    queryKey: accountKeys.profile,
    queryFn: async () => syncSession(await unwrap(api.GET("/api/v1/me"))),
    enabled: enabled && session.status === "signed-in",
    refetchOnWindowFocus,
  });
}

/** Saves profile changes; the cached profile and the session user are updated from the response. */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateProfileRequest) => unwrap(api.PATCH("/api/v1/me", { body })),
    onSuccess: (profile) => {
      queryClient.setQueryData(accountKeys.profile, syncSession(profile));
    },
  });
}

/** Changes the password (needs the current one). Other devices are signed out; this one stays signed in. */
export function useChangePassword() {
  return useMutation({
    mutationFn: (body: ChangePasswordRequest) => unwrap(api.POST("/api/v1/me/password", { body })),
  });
}

/** Adds a first password to an account without one (Google-only users). */
export function useSetPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SetPasswordRequest) => unwrap(api.POST("/api/v1/me/set-password", { body })),
    onSuccess: (profile) => {
      queryClient.setQueryData(accountKeys.profile, syncSession(profile));
    },
  });
}

/**
 * Deletes the account (`DELETE /me`): it is anonymised, every session ends and the refresh cookie is
 * cleared. A 409 ACCOUNT_HAS_OPEN_COMMITMENTS lists what to settle first in `details.blockers`. On
 * success the caller reloads the app (dropping the in-memory session, caches and live connections).
 */
export function useDeleteAccount() {
  return useMutation({
    mutationFn: (body: DeleteAccountRequest) => unwrap(api.DELETE("/api/v1/me", { body })),
  });
}
