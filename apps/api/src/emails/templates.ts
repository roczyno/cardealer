import { renderEmail, type RenderedEmail } from "./layout.ts";

// One function per email the platform sends. Each takes plain data and returns the rendered email.

export function verifyEmailTemplate({ firstName, verifyUrl }: { firstName: string; verifyUrl: string }): RenderedEmail {
  return renderEmail({
    subject: "Verify your email for CarDealer",
    greeting: `Hi ${firstName},`,
    blocks: [
      { paragraph: "Welcome to CarDealer. Confirm this is your email address to start bidding and selling." },
      { action: "Verify my email", url: verifyUrl },
      { paragraph: "This link works once and expires in 24 hours. If you didn't sign up, you can ignore this email." },
    ],
  });
}

export function signUpAttemptTemplate({
  firstName,
  loginUrl,
  forgotPasswordUrl,
  verifyUrl,
}: {
  firstName: string;
  loginUrl: string;
  forgotPasswordUrl: string;
  /** Present when the account is not verified yet: a fresh verification link. */
  verifyUrl?: string;
}): RenderedEmail {
  return renderEmail({
    subject: "Someone tried to sign up with your email",
    greeting: `Hi ${firstName},`,
    blocks: [
      {
        paragraph:
          "Someone just tried to create a CarDealer account with this email address, but you already have one. " +
          "If that was you, there's no need to sign up again.",
      },
      ...(verifyUrl
        ? [
            { paragraph: "Your email isn't verified yet. Verify it to start bidding and selling:" },
            { action: "Verify my email", url: verifyUrl },
          ]
        : []),
      { action: "Log in", url: loginUrl },
      { action: "Forgot your password? Reset it", url: forgotPasswordUrl },
      { paragraph: "If it wasn't you, you can ignore this email. Your account is unchanged." },
    ],
  });
}

export function passwordResetTemplate({ firstName, resetUrl }: { firstName: string; resetUrl: string }): RenderedEmail {
  return renderEmail({
    subject: "Reset your CarDealer password",
    greeting: `Hi ${firstName},`,
    blocks: [
      { paragraph: "We received a request to reset the password for your CarDealer account." },
      { action: "Choose a new password", url: resetUrl },
      {
        paragraph:
          "This link works once and expires in 30 minutes. If you didn't ask to reset your password, you can ignore " +
          "this email: your password stays the same.",
      },
    ],
  });
}
