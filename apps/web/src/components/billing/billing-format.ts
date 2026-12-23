import type { Plan, PaymentStatus } from "@cardealer/contracts";

export const planName = (plan: Plan) => ({ FREE: "Free", STANDARD: "Standard", PREMIUM: "Premium" })[plan];

/** Cheapest first, as the API orders them. */
export const PLAN_ORDER: readonly Plan[] = ["FREE", "STANDARD", "PREMIUM"];

const day = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
const dayTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A date in the viewer's local time, e.g. "31 January 2026". */
export const formatDay = (iso: string) => day.format(new Date(iso));
/** A date and time in the viewer's local time. */
export const formatDayTime = (iso: string) => dayTime.format(new Date(iso));

const exact = new Intl.NumberFormat("en-GH", { style: "currency", currency: "GHS" });
/** An amount in pesewas to the pesewa, as on a receipt: "GH₵150.00". */
export const formatAmount = (pesewas: number, currency = "GHS") =>
  currency === "GHS" ? exact.format(pesewas / 100) : `${currency} ${(pesewas / 100).toFixed(2)}`;

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  PENDING: "Pending",
  SUCCEEDED: "Paid",
  FAILED: "Failed",
};

/** "Up to 5 Auctions at a time" / "Unlimited Auctions". */
export const describeLimit = (limit: number | null) =>
  limit === null ? "Unlimited Auctions" : `Up to ${limit} Auction${limit === 1 ? "" : "s"} at a time`;

/** "card" / "mobile_money" as people say them. */
export const describeChannel = (channel: string | null) =>
  channel ? ({ card: "Card", mobile_money: "Mobile money", bank: "Bank", ussd: "USSD" }[channel] ?? channel) : null;
