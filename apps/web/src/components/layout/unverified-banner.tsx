import { Link, useLocation } from "react-router";
import { useProfile } from "@/api/account";
import { describeError, useResendVerification } from "@/api/auth";
import { useSession } from "@/auth/session";
import { Button } from "@/components/ui/button";

// Pages that already deal with verification themselves.
const HIDDEN_ON = ["/account", "/verify-email"];

/**
 * A site-wide prompt for signed-in users who haven't verified their email yet. It checks the profile
 * whenever the window regains focus, so it goes away once the link is opened in another tab.
 */
export function UnverifiedBanner() {
  const session = useSession();
  const { pathname } = useLocation();
  const unverified = session.status === "signed-in" && !session.user.verified;
  useProfile({ enabled: unverified, refetchOnWindowFocus: true });
  const resend = useResendVerification();

  if (session.status !== "signed-in" || session.user.verified || HIDDEN_ON.includes(pathname)) return null;
  const { email } = session.user;

  return (
    <aside aria-label="Email verification" className="border-b border-accent/60 bg-accent/15">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
        <p className="flex-1 basis-64">
          <strong className="font-semibold">Verify your email address</strong> to bid on and sell cars. Open the link we
          sent to <span className="break-all">{email}</span>.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <p aria-live="polite" className="empty:hidden">
            {resend.isSuccess && "We've sent a new link. Check your inbox."}
            {resend.isError && <span className="text-destructive">{describeError(resend.error)}</span>}
          </p>
          {!resend.isSuccess && (
            <Button size="sm" variant="outline" disabled={resend.isPending} onClick={() => resend.mutate(email)}>
              {resend.isPending ? "Sending…" : "Resend link"}
            </Button>
          )}
          <Button size="sm" variant="link" asChild>
            <Link to="/account">Your account</Link>
          </Button>
        </div>
      </div>
    </aside>
  );
}
