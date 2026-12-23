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

/** How a password was changed: with a reset link, or from the account page. */
/** How the password changed: reset with an emailed link, changed on the account page, or set (added) by a Google-only user. */
export type PasswordChangeKind = "reset" | "changed" | "set";

const passwordChangeNotices: Record<PasswordChangeKind, { subject: string; paragraph: string }> = {
  reset: {
    subject: "Your CarDealer password was changed",
    paragraph:
      "The password for your CarDealer account was just reset with a link we emailed you, and every device that was signed in has been signed out.",
  },
  changed: {
    subject: "Your CarDealer password was changed",
    paragraph: "The password for your CarDealer account was just changed from your account page, and your other devices have been signed out.",
  },
  set: {
    subject: "A password was added to your CarDealer account",
    paragraph:
      "A password was just added to your CarDealer account from your account page. You can now log in with your email and that password, as well as with Google.",
  },
};

export function passwordChangedTemplate({
  firstName,
  how,
  forgotPasswordUrl,
}: {
  firstName: string;
  how: PasswordChangeKind;
  forgotPasswordUrl: string;
}): RenderedEmail {
  const notice = passwordChangeNotices[how];
  return renderEmail({
    subject: notice.subject,
    greeting: `Hi ${firstName},`,
    blocks: [
      { paragraph: notice.paragraph },
      { paragraph: "If this was you, there's nothing more to do." },
      { paragraph: "If it wasn't you, reset your password straight away to lock anyone else out:" },
      { action: "Reset my password", url: forgotPasswordUrl },
    ],
  });
}

const usd = (amount: number) => `$${amount.toFixed(2)}`;

/** To every Admin, once a month, when AI spend reaches the monthly budget (AI_MONTHLY_BUDGET_USD). */
export function aiBudgetAlarmTemplate({
  firstName,
  month,
  spentUsd,
  budgetUsd,
}: {
  firstName: string;
  month: string;
  spentUsd: number;
  budgetUsd: number;
}): RenderedEmail {
  return renderEmail({
    subject: `AI budget reached for ${month}: ${usd(spentUsd)} of ${usd(budgetUsd)}`,
    greeting: `Hi ${firstName},`,
    blocks: [
      {
        paragraph:
          `CarDealer's AI features have cost ${usd(spentUsd)} so far in ${month}, reaching the monthly budget of ` +
          `${usd(budgetUsd)}. AI features keep working; each user is still held to their daily quota.`,
      },
      {
        paragraph:
          "To cut spending, switch individual features off with their AI_FEATURE_* flags, or raise " +
          "AI_MONTHLY_BUDGET_USD if this spend is expected. You won't get another alert this month.",
      },
    ],
  });
}

/**
 * The email copy of a notification (#28): its stored title and text, a button to where it leads, and
 * how to switch these emails off.
 */
export function notificationEmailTemplate({
  firstName,
  title,
  body,
  action,
  url,
  settingsUrl,
}: {
  firstName: string;
  title: string;
  body: string;
  action: string;
  url: string;
  settingsUrl: string;
}): RenderedEmail {
  return renderEmail({
    subject: title,
    greeting: `Hi ${firstName},`,
    blocks: [
      { paragraph: body },
      { action, url },
      { paragraph: `You get this email because of your notification settings. To change them, go to ${settingsUrl}` },
    ],
  });
}
