import { createBrowserRouter } from "react-router";
import { GuestOnly, RequireAuth } from "@/auth/route-guards";
import { RootLayout } from "@/components/layout/root-layout";
import { AccountPage } from "@/pages/account-page";
import { AuctionPage } from "@/pages/auction-page";
import { BrowsePage } from "@/pages/browse-page";
import { CheckInboxPage } from "@/pages/check-inbox-page";
import { ForgotPasswordPage } from "@/pages/forgot-password-page";
import { HomePage } from "@/pages/home-page";
import { LoginPage } from "@/pages/login-page";
import { MyAuctionsPage } from "@/pages/my-auctions-page";
import { MyBidsPage } from "@/pages/my-bids-page";
import { NotFoundPage } from "@/pages/not-found-page";
import { ResetPasswordPage } from "@/pages/reset-password-page";
import { SellPage } from "@/pages/sell-page";
import { SignUpPage } from "@/pages/sign-up-page";
import { VerifyEmailPage } from "@/pages/verify-email-page";

/**
 * Every page is a child of the root layout. Add new routes above the catch-all: pages that need a
 * signed-in user go under RequireAuth; log in and sign up go under GuestOnly.
 */
export const router = createBrowserRouter([
  {
    element: <RootLayout />,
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
        ],
      },
      { path: "signup/check-inbox", element: <CheckInboxPage /> },
      { path: "verify-email", element: <VerifyEmailPage /> },
      // Open to everyone: a signed-in user may also follow a reset link.
      { path: "forgot-password", element: <ForgotPasswordPage /> },
      { path: "reset-password", element: <ResetPasswordPage /> },
      { path: "auctions", element: <BrowsePage /> },
      { path: "auctions/:id", element: <AuctionPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
