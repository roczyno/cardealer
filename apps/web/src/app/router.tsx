import type { ComponentType } from "react";
import { createBrowserRouter, Navigate } from "react-router";
import { GuestOnly, RequireAdmin, RequireAuth } from "@/auth/route-guards";
import { RootLayout } from "@/components/layout/root-layout";
import { AuctionPage } from "@/pages/auction-page";
import { BrowsePage } from "@/pages/browse-page";
import { CheckInboxPage } from "@/pages/check-inbox-page";
import { ForgotPasswordPage } from "@/pages/forgot-password-page";
import { HomePage } from "@/pages/home-page";
import { LoginPage } from "@/pages/login-page";
import { NotFoundPage } from "@/pages/not-found-page";
import { ProfilePage } from "@/pages/profile-page";
import { RouteErrorPage } from "@/pages/route-error-page";
import { ResetPasswordPage } from "@/pages/reset-password-page";
import { SignUpPage } from "@/pages/sign-up-page";
import { VerifyEmailPage } from "@/pages/verify-email-page";

/**
 * A route whose page is loaded on first visit (its own chunk), keeping the first load small. Public
 * pages that visitors land on (home, browse, an Auction, log in, ...) stay in the main bundle.
 */
function page<M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M & string) {
  return async () => ({ Component: (await load())[name] as ComponentType });
}

/**
 * Every page is a child of the root layout. Add new routes above the catch-all: pages that need a
 * signed-in user go under RequireAuth (load them with `page(...)`); log in and sign up go under GuestOnly.
 */
export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    // A page that crashes while rendering: reported, and replaced by a way out.
    errorElement: <RouteErrorPage />,
    // Shown for the moment a lazily loaded page (opened directly) takes to arrive.
    hydrateFallbackElement: <div className="min-h-dvh" aria-busy="true" />,
    children: [
      { index: true, element: <HomePage /> },
      {
        element: <GuestOnly />,
        children: [
          { path: "login", element: <LoginPage /> },
          { path: "signup", element: <SignUpPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: "account", lazy: page(() => import("@/pages/account-page"), "AccountPage") },
          { path: "sell", lazy: page(() => import("@/pages/sell-page"), "SellPage") },
          { path: "my-auctions", lazy: page(() => import("@/pages/my-auctions-page"), "MyAuctionsPage") },
          { path: "my-bids", lazy: page(() => import("@/pages/my-bids-page"), "MyBidsPage") },
          { path: "dashboard", lazy: page(() => import("@/pages/dashboard-page"), "DashboardPage") },
          { path: "watchlist", lazy: page(() => import("@/pages/watchlist-page"), "WatchlistPage") },
          { path: "sales", lazy: page(() => import("@/pages/sales-page"), "SalesPage") },
          { path: "sales/:id", lazy: page(() => import("@/pages/sale-page"), "SalePage") },
          { path: "notifications", lazy: page(() => import("@/pages/notifications-page"), "NotificationsPage") },
          // Plan, usage, buying a Plan (Paystack), payment history. Paystack returns to /billing/callback.
          { path: "billing", lazy: page(() => import("@/pages/billing-page"), "BillingPage") },
          { path: "billing/callback", lazy: page(() => import("@/pages/billing-callback-page"), "BillingCallbackPage") },
          { path: "billing/receipts/:reference", lazy: page(() => import("@/pages/receipt-page"), "ReceiptPage") },
          { path: "conversations", lazy: page(() => import("@/pages/conversations-page"), "ConversationsPage") },
          // `?draft=` pre-fills the message box.
          { path: "conversations/:id", lazy: page(() => import("@/pages/conversation-page"), "ConversationPage") },
          // "Ask the Seller": opens or reuses the Conversation, then shows it (`?draft=` is passed on).
          { path: "auctions/:id/ask", lazy: page(() => import("@/pages/ask-seller-page"), "AskSellerPage") },
        ],
      },
      {
        // Admins only (anyone else sees Not found): Reports queue, Auctions, users, audit log.
        path: "admin",
        element: <RequireAdmin forbidden={<NotFoundPage />} />,
        children: [
          {
            lazy: page(() => import("@/components/admin/admin-shell"), "AdminLayout"),
            children: [
              { index: true, element: <Navigate to="reports" replace /> },
              { path: "reports", lazy: page(() => import("@/pages/admin-pages"), "AdminReportsPage") },
              { path: "auctions", lazy: page(() => import("@/pages/admin-pages"), "AdminAuctionsPage") },
              { path: "users", lazy: page(() => import("@/pages/admin-pages"), "AdminUsersPage") },
              { path: "users/:id", lazy: page(() => import("@/pages/admin-pages"), "AdminUserPage") },
              { path: "audit-log", lazy: page(() => import("@/pages/admin-pages"), "AdminAuditLogPage") },
            ],
          },
        ],
      },
      { path: "signup/check-inbox", element: <CheckInboxPage /> },
      { path: "verify-email", element: <VerifyEmailPage /> },
      // Open to everyone: a signed-in user may also follow a reset link.
      { path: "forgot-password", element: <ForgotPasswordPage /> },
      { path: "reset-password", element: <ResetPasswordPage /> },
      { path: "auctions", element: <BrowsePage /> },
      { path: "auctions/:id", element: <AuctionPage /> },
      // Public profile: Reputation, recent Ratings and Active Auctions.
      { path: "users/:id", element: <ProfilePage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
