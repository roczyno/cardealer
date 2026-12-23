import {
  PaymentGatewayError,
  type PaymentGateway,
  type ProviderTransaction,
  type StartTransaction,
} from "../../ports/payment-gateway.ts";

/** Where the API serves the fake checkout page (see `fakePaystackRoutes`). */
export const FAKE_PAYSTACK_PATH = "/api/v1/__fake-paystack__";

/** Signs webhooks when no real secret key is configured (development and Playwright servers only). */
export const FAKE_PAYSTACK_SECRET_KEY = "sk_test_cardealer_fake_paystack_key";

export interface FakeTransaction extends ProviderTransaction {
  /** What checkout asked for. */
  started: StartTransaction;
}

/** A Paystack `charge.success` webhook event, as Paystack sends it (the fields the app reads). */
export interface PaystackChargeEvent {
  event: "charge.success";
  data: {
    id: number;
    reference: string;
    status: "success";
    amount: number;
    currency: string;
    channel: string;
    paid_at: string;
    metadata: Record<string, string>;
    customer: { email: string };
  };
}

/**
 * Paystack stand-in for tests, Playwright and local development: remembers every transaction started,
 * and lets the test (or the fake checkout page) pay or decline it. Paying returns the `charge.success`
 * event Paystack would send; delivering it (signed) to the webhook is the caller's job.
 */
export class FakePaystack implements PaymentGateway {
  readonly transactions = new Map<string, FakeTransaction>();
  private readonly checkoutUrl: string;
  private readonly now: () => Date;
  private failures = 0;
  private sequence = 1;

  constructor(options: { checkoutUrl: string; now: () => Date }) {
    this.checkoutUrl = options.checkoutUrl.replace(/\/+$/, "");
    this.now = options.now;
  }

  /** The next `count` calls to Paystack fail as if it were down. */
  failNext(count = 1) {
    this.failures = count;
  }

  async startTransaction(input: StartTransaction): Promise<{ authorizationUrl: string }> {
    this.maybeFail();
    this.transactions.set(input.reference, {
      reference: input.reference,
      status: "abandoned",
      amount: input.amount,
      currency: input.currency,
      paidAt: null,
      channel: null,
      started: input,
    });
    return { authorizationUrl: `${this.checkoutUrl}/checkout/${encodeURIComponent(input.reference)}` };
  }

  async fetchTransaction(reference: string): Promise<ProviderTransaction | null> {
    this.maybeFail();
    const transaction = this.transactions.get(reference);
    if (!transaction) return null;
    const { reference: ref, status, amount, currency, paidAt, channel } = transaction;
    return { reference: ref, status, amount, currency, paidAt, channel };
  }

  /** The most recently started transaction (tests: "what did checkout ask Paystack for?"). */
  get last(): FakeTransaction | undefined {
    return [...this.transactions.values()].at(-1);
  }

  /**
   * The payer pays on the checkout page. `charged` overrides what Paystack reports as charged (e.g. a
   * different amount). Returns the `charge.success` event Paystack would deliver to the webhook.
   */
  pay(reference: string, charged: { amount?: number; currency?: string; channel?: string } = {}): PaystackChargeEvent {
    const transaction = this.require(reference);
    transaction.status = "success";
    transaction.amount = charged.amount ?? transaction.started.amount;
    transaction.currency = charged.currency ?? transaction.started.currency;
    transaction.channel = charged.channel ?? "card";
    transaction.paidAt = this.now();
    return {
      event: "charge.success",
      data: {
        id: this.sequence++,
        reference,
        status: "success",
        amount: transaction.amount,
        currency: transaction.currency,
        channel: transaction.channel,
        paid_at: transaction.paidAt.toISOString(),
        metadata: transaction.started.metadata,
        customer: { email: transaction.started.email },
      },
    };
  }

  /** The payer's card or wallet is declined. Paystack sends no webhook for it; verify reports "failed". */
  decline(reference: string) {
    this.require(reference).status = "failed";
  }

  private require(reference: string): FakeTransaction {
    const transaction = this.transactions.get(reference);
    if (!transaction) throw new Error(`FakePaystack: no transaction ${reference}`);
    return transaction;
  }

  private maybeFail() {
    if (this.failures > 0) {
      this.failures -= 1;
      throw new PaymentGatewayError("FakePaystack: Paystack is unavailable");
    }
  }
}
