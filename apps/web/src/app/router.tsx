import { createBrowserRouter } from "react-router";
import { RootLayout } from "@/components/layout/root-layout";
import { CheckInboxPage } from "@/pages/check-inbox-page";
import { HomePage } from "@/pages/home-page";
import { NotFoundPage } from "@/pages/not-found-page";
import { SignUpPage } from "@/pages/sign-up-page";
import { VerifyEmailPage } from "@/pages/verify-email-page";

/** Every page is a child of the root layout. Add new routes above the catch-all. */
export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "signup", element: <SignUpPage /> },
      { path: "signup/check-inbox", element: <CheckInboxPage /> },
      { path: "verify-email", element: <VerifyEmailPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
