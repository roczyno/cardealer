import { useEffect } from "react";
import { Outlet, useLocation } from "react-router";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { UnverifiedBanner } from "./unverified-banner";

export function RootLayout() {
  const { pathname } = useLocation();
  // A new page starts at the top. Query-only changes (browse filters, paging) leave the scroll alone.
  // (Not ScrollRestoration: it writes to sessionStorage on every page, which the session journey forbids.)
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <SiteHeader />
      <UnverifiedBanner />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}
