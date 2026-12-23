import { useEffect, useEffectEvent, useRef, useState } from "react";
import { describeError, useAvailableSignInMethods, useGoogleSignIn } from "@/api/auth";
import { Alert } from "@/components/ui/alert";
import { loadGoogleIdentity, type GoogleButtonOptions } from "@/lib/google-identity";

/**
 * "Continue with Google" above the email form, with an "or" divider. Renders nothing while the API's
 * available sign-in methods are loading, or when Google sign-in is off. Once signed in, the GuestOnly
 * guard redirects (to the return path, if any), as after logging in.
 */
export function GoogleSignIn({ text = "continue_with" }: { text?: GoogleButtonOptions["text"] }) {
  const methods = useAvailableSignInMethods();
  const clientId = methods.data?.google?.clientId;
  if (!clientId) return null;
  return (
    <>
      <GoogleButton clientId={clientId} text={text} />
      <div className="flex items-center gap-3 text-xs text-muted-foreground uppercase" aria-hidden>
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
    </>
  );
}

function GoogleButton({ clientId, text }: { clientId: string; text: GoogleButtonOptions["text"] }) {
  const container = useRef<HTMLDivElement>(null);
  const signIn = useGoogleSignIn();
  // Google calls back long after the effect ran: always reach the latest mutate.
  const onCredential = useEffectEvent((credential: string) => signIn.mutate(credential));
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadGoogleIdentity()
      .then((google) => {
        const parent = container.current;
        if (cancelled || !parent) return;
        google.initialize({ client_id: clientId, callback: ({ credential }) => onCredential(credential), ux_mode: "popup" });
        google.renderButton(parent, {
          type: "standard",
          theme: "outline",
          size: "large",
          shape: "rectangular",
          text,
          logo_alignment: "center",
          // Google's button is at most 400px wide.
          width: Math.min(400, Math.max(200, parent.offsetWidth)),
        });
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, text]);

  return (
    <div className="grid gap-2">
      <div ref={container} className="flex min-h-10 justify-center" aria-busy={signIn.isPending} />
      <div aria-live="polite" className="empty:hidden">
        {signIn.isPending && <p className="text-center text-sm text-muted-foreground">Signing in with Google…</p>}
        {signIn.isError && (
          <Alert role="alert" variant="destructive">
            {describeError(signIn.error)}
          </Alert>
        )}
        {unavailable && <p className="text-center text-sm text-muted-foreground">Google sign-in can't be reached right now.</p>}
      </div>
    </div>
  );
}
