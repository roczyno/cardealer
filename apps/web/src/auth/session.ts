import { REFRESH_PATH, type SessionResponse, type SessionUser } from "@cardealer/contracts";
import { useSyncExternalStore } from "react";

// The signed-in session, kept in memory only: the access token never touches localStorage or a
// readable cookie. The refresh token lives in an httpOnly cookie the API sets; a reload restores the
// session by refreshing once (`restoreSession`).

export type SessionState =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "signed-in"; user: SessionUser };

export const apiBaseUrl: string = import.meta.env.VITE_API_URL ?? "";

let accessToken: string | null = null;
let state: SessionState = { status: "loading" };
const listeners = new Set<() => void>();

function publish(next: SessionState) {
  state = next;
  for (const listener of listeners) listener();
}

/** Calls `listener` whenever the session changes (log in, log out, refresh). Returns the unsubscribe. */
export const subscribeToSession = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The current session, outside React. */
export const getSession = (): SessionState => state;

/** The current session. Components re-render when it changes. */
export function useSession(): SessionState {
  return useSyncExternalStore(subscribeToSession, () => state);
}

export const getAccessToken = () => accessToken;

/** Stores a session returned by log in or refresh. */
export function setSession(session: SessionResponse) {
  accessToken = session.accessToken;
  publish({ status: "signed-in", user: session.user });
}

/**
 * Brings the signed-in user up to date with fresher data from the API (e.g. the profile after an edit,
 * or after the email was verified in another tab). Ignored when signed out or for another user.
 */
export function updateSessionUser(changes: Partial<Pick<SessionUser, "firstName" | "lastName" | "verified">> & { id: string }) {
  const current = state;
  if (current.status !== "signed-in" || current.user.id !== changes.id) return;
  const user = { ...current.user, ...changes };
  const changed = (["firstName", "lastName", "verified"] as const).some((key) => user[key] !== current.user[key]);
  if (changed) publish({ status: "signed-in", user });
}

export function clearSession() {
  accessToken = null;
  publish({ status: "signed-out" });
}

let refreshing: Promise<boolean> | null = null;

async function requestRefresh(): Promise<boolean> {
  try {
    const response = await fetch(`${apiBaseUrl}${REFRESH_PATH}`, { method: "POST", credentials: "include" });
    if (response.ok) {
      setSession((await response.json()) as SessionResponse);
      return true;
    }
    // Any refusal (401) ends the session; a 429 or 5xx keeps what we have and lets the caller fail.
    if (response.status === 401) clearSession();
    else if (state.status === "loading") clearSession();
    return false;
  } catch {
    if (state.status === "loading") clearSession();
    return false;
  }
}

/**
 * Exchanges the refresh cookie for a new access token. Concurrent callers share one request, and
 * tabs take turns (Web Locks), because the API treats a refresh token used twice as stolen.
 * Resolves to whether the session is signed in afterwards.
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (
    navigator.locks ? navigator.locks.request("cardealer-session-refresh", requestRefresh) : requestRefresh()
  ).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

let restoring: Promise<boolean> | null = null;

/** Restores the session on page load (once). Until it settles the session status is "loading". */
export function restoreSession(): Promise<boolean> {
  restoring ??= refreshSession();
  return restoring;
}
