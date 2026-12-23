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
