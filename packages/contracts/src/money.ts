import { z } from "zod";

/** The Platform Currency: every price, Bid and payment on the platform is in it. */
export const PLATFORM_CURRENCY = "GHS";
export const PlatformCurrencySchema = z
  .literal(PLATFORM_CURRENCY)
  .meta({ id: "PlatformCurrency", description: "The Platform Currency (Ghana cedis)" });
export type PlatformCurrency = z.infer<typeof PlatformCurrencySchema>;

/** The largest amount the platform accepts, in pesewas (GHS 10,000,000); amounts are stored as 32-bit integers. */
export const MAX_AMOUNT_PESEWAS = 1_000_000_000;

/** An amount of money in pesewas (GHS 1 = 100 pesewas). */
export const PesewasSchema = z
  .number()
  .int("Use whole pesewas")
  .positive("Enter an amount above zero")
  .max(MAX_AMOUNT_PESEWAS, "Enter at most GHS 10,000,000")
  .meta({ description: "Amount in pesewas (GHS 1 = 100 pesewas)", example: 5_000_000 });

const exact = new Intl.NumberFormat("en-GH", { style: "currency", currency: PLATFORM_CURRENCY });
const whole = new Intl.NumberFormat("en-GH", { style: "currency", currency: PLATFORM_CURRENCY, maximumFractionDigits: 0 });
const exactNumber = new Intl.NumberFormat("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const wholeNumber = new Intl.NumberFormat("en-GH", { maximumFractionDigits: 0 });

/**
 * An amount in pesewas as people read it: to the pesewa, as on a receipt ("GH₵150.00"), or with
 * `wholeCedis` rounded down to whole cedis, as on an Auction ("GH₵50,000"). With `currencyCode` the
 * amount starts with the currency code and a plain space instead ("GHS 50,000"), for plain text such
 * as AI prompts.
 */
export function formatMoney(pesewas: number, options: { wholeCedis?: boolean; currencyCode?: boolean } = {}): string {
  if (options.currencyCode) {
    const amount = options.wholeCedis ? wholeNumber.format(Math.floor(pesewas / 100)) : exactNumber.format(pesewas / 100);
    return `${PLATFORM_CURRENCY} ${amount}`;
  }
  return options.wholeCedis ? whole.format(Math.floor(pesewas / 100)) : exact.format(pesewas / 100);
}
