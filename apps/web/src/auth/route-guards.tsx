import type * as React from "react";
import { LoaderCircle } from "lucide-react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";
import { useSession } from "./session";

/** A same-site path to return to after logging in; anything else (other sites, odd values) becomes "/". */
export function safeReturnPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}

/** The log-in URL that brings the user back to `path` afterwards. */
export const loginPath = (path: string) => (path === "/" ? "/login" : `/login?returnTo=${encodeURIComponent(path)}`);

function SessionLoading() {
  return (
    <div className="grid place-items-center py-24 text-muted-foreground" role="status" aria-label="Loading your session">
      <LoaderCircle className="size-6 animate-spin" aria-hidden />
    </div>
  );
}

/** Layout route for pages that need a signed-in user. Visitors are sent to log in, with a return path. */
export function RequireAuth() {
  const session = useSession();
  const location = useLocation();
  if (session.status === "loading") return <SessionLoading />;
  if (session.status === "signed-out") {
    return <Navigate to={loginPath(`${location.pathname}${location.search}${location.hash}`)} replace />;
  }
  return <Outlet />;
}

/**
 * Layout route for log in and sign up. Signed-in users go to the return path (or home) instead. While
 * the session is restoring the page is shown at once (most visitors are signed out), so it neither
 * waits nor jumps when the form replaces a spinner.
 */
export function GuestOnly() {
  const session = useSession();
  const [searchParams] = useSearchParams();
  if (session.status === "signed-in") return <Navigate to={safeReturnPath(searchParams.get("returnTo"))} replace />;
  return <Outlet />;
}

/** Layout route for the admin screens: visitors log in first; signed-in users who aren't Admins get Not found. */
export function RequireAdmin({ forbidden }: { forbidden: React.ReactNode }) {
  const session = useSession();
  const location = useLocation();
  if (session.status === "loading") return <SessionLoading />;
  if (session.status === "signed-out") {
    return <Navigate to={loginPath(`${location.pathname}${location.search}${location.hash}`)} replace />;
  }
  if (session.user.role !== "ADMIN") return <>{forbidden}</>;
  return <Outlet />;
}
