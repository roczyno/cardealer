/** What checkout asks the payment provider (Paystack) to charge. */
export interface StartTransaction {
  /** Our Payment's reference; the provider uses it as the transaction's reference. */
  reference: string;
  /** The payer's email (Paystack requires one). */
  email: string;
  /** In the currency's subunit (pesewas). */
  amount: number;
  currency: string;
  /** Where the provider returns the browser after checkout (it adds `?reference=`). */
  callbackUrl: string;
  /** Returned with the transaction and in webhooks (user, Plan, ...). */
  metadata: Record<string, string>;
}

/**
 * The provider's view of a transaction. `status` is Paystack's: "success" and "failed" are final;
 * anything else ("abandoned", "ongoing", "pending", ...) means not paid yet.
 */
export interface ProviderTransaction {
  reference: string;
  status: string;
  /** In the currency's subunit (pesewas). */
  amount: number;
  currency: string;
  paidAt: Date | null;
  /** How it was paid (card, mobile_money, ...), when the provider says. */
  channel: string | null;
}

/** The provider could not be reached or refused the request. */
export class PaymentGatewayError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PaymentGatewayError";
  }
}

/**
 * The payment provider (Paystack, spec 4.2). Webhook signatures are checked by the billing module
 * itself (HMAC SHA-512 with the secret key), not here, so that check is the same code with any adapter.
 */
export interface PaymentGateway {
  /** Starts a transaction and returns the hosted checkout page to send the browser to. Throws PaymentGatewayError. */
  startTransaction(input: StartTransaction): Promise<{ authorizationUrl: string }>;
  /** Asks the provider for a transaction (the verify call); null if it doesn't know the reference. Throws PaymentGatewayError. */
  fetchTransaction(reference: string): Promise<ProviderTransaction | null>;
}
