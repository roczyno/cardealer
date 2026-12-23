import { Outlet, ScrollRestoration } from "react-router";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { UnverifiedBanner } from "./unverified-banner";

export function RootLayout() {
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
      {/* New page: back to the top (or the remembered position). Query-only changes, e.g. browse filters, keep it. */}
      <ScrollRestoration getKey={(location) => location.pathname} />
    </div>
  );
}
