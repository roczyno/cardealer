import { createBrowserRouter, Navigate } from "react-router";
import { GuestOnly, RequireAdmin, RequireAuth } from "@/auth/route-guards";
import { AdminLayout } from "@/components/admin/admin-shell";
import { RootLayout } from "@/components/layout/root-layout";
import { AccountPage } from "@/pages/account-page";
import {
  AdminAuctionsPage,
  AdminAuditLogPage,
  AdminReportsPage,
  AdminUserPage,
  AdminUsersPage,
} from "@/pages/admin-pages";
import { AskSellerPage } from "@/pages/ask-seller-page";
import { AuctionPage } from "@/pages/auction-page";
import { BillingCallbackPage } from "@/pages/billing-callback-page";
import { BillingPage } from "@/pages/billing-page";
import { BrowsePage } from "@/pages/browse-page";
import { CheckInboxPage } from "@/pages/check-inbox-page";
import { ConversationPage } from "@/pages/conversation-page";
import { ConversationsPage } from "@/pages/conversations-page";
import { ForgotPasswordPage } from "@/pages/forgot-password-page";
import { HomePage } from "@/pages/home-page";
import { LoginPage } from "@/pages/login-page";
import { MyAuctionsPage } from "@/pages/my-auctions-page";
import { MyBidsPage } from "@/pages/my-bids-page";
import { NotFoundPage } from "@/pages/not-found-page";
import { NotificationsPage } from "@/pages/notifications-page";
import { ProfilePage } from "@/pages/profile-page";
import { ReceiptPage } from "@/pages/receipt-page";
import { RouteErrorPage } from "@/pages/route-error-page";
import { ResetPasswordPage } from "@/pages/reset-password-page";
import { SellPage } from "@/pages/sell-page";
import { SalePage } from "@/pages/sale-page";
import { SalesPage } from "@/pages/sales-page";
import { SignUpPage } from "@/pages/sign-up-page";
import { VerifyEmailPage } from "@/pages/verify-email-page";
import { WatchlistPage } from "@/pages/watchlist-page";

/**
 * Every page is a child of the root layout. Add new routes above the catch-all: pages that need a
 * signed-in user go under RequireAuth; log in and sign up go under GuestOnly.
 */
export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    // A page that crashes while rendering: reported, and replaced by a way out.
    errorElement: <RouteErrorPage />,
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
          { path: "account", element: <AccountPage /> },
          { path: "sell", element: <SellPage /> },
          { path: "my-auctions", element: <MyAuctionsPage /> },
          { path: "my-bids", element: <MyBidsPage /> },
          { path: "watchlist", element: <WatchlistPage /> },
          { path: "sales", element: <SalesPage /> },
          { path: "sales/:id", element: <SalePage /> },
          { path: "notifications", element: <NotificationsPage /> },
          // Plan, usage, buying a Plan (Paystack), payment history. Paystack returns to /billing/callback.
          { path: "billing", element: <BillingPage /> },
          { path: "billing/callback", element: <BillingCallbackPage /> },
          { path: "billing/receipts/:reference", element: <ReceiptPage /> },
          { path: "conversations", element: <ConversationsPage /> },
          // `?draft=` pre-fills the message box.
          { path: "conversations/:id", element: <ConversationPage /> },
          // "Ask the Seller": opens or reuses the Conversation, then shows it (`?draft=` is passed on).
          { path: "auctions/:id/ask", element: <AskSellerPage /> },
        ],
      },
      {
        // Admins only (anyone else sees Not found): Reports queue, Auctions, users, audit log.
        path: "admin",
        element: <RequireAdmin forbidden={<NotFoundPage />} />,
        children: [
          {
            element: <AdminLayout />,
            children: [
              { index: true, element: <Navigate to="reports" replace /> },
              { path: "reports", element: <AdminReportsPage /> },
              { path: "auctions", element: <AdminAuctionsPage /> },
              { path: "users", element: <AdminUsersPage /> },
              { path: "users/:id", element: <AdminUserPage /> },
              { path: "audit-log", element: <AdminAuditLogPage /> },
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
