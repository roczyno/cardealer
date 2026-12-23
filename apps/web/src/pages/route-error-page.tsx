import { useEffect } from "react";
import { useRouteError } from "react-router";
import { reportError } from "@/lib/monitoring";

/** Shown instead of a page that crashed. Plain links (full reloads), since the app itself may be broken. */
export function RouteErrorPage() {
  const error = useRouteError();
  useEffect(() => reportError(error), [error]);

  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground">We’ve been told about it. Try again, or go back to the home page.</p>
      <div className="flex gap-3">
        <a className="rounded-md bg-primary px-4 py-2 text-primary-foreground" href={window.location.href}>
          Try again
        </a>
        <a className="rounded-md border px-4 py-2" href="/">
          Home
        </a>
      </div>
    </main>
  );
}
