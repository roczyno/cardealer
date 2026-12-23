import {
  PaymentGatewayError,
  type PaymentGateway,
  type ProviderTransaction,
  type StartTransaction,
} from "../../ports/payment-gateway.ts";

export interface PaystackOptions {
  secretKey: string;
  /** Default https://api.paystack.co. */
  baseUrl?: string;
  timeoutMs?: number;
}

interface PaystackEnvelope<T> {
  status?: boolean;
  message?: string;
  data?: T;
}

interface PaystackTransactionData {
  reference: string;
  status: string;
  amount: number;
  currency: string;
  paid_at?: string | null;
  paidAt?: string | null;
  channel?: string | null;
}

/** Production adapter: Paystack's REST API (https://paystack.com/docs/api/transaction/). */
export class PaystackGateway implements PaymentGateway {
  private readonly options: Required<PaystackOptions>;

  constructor(options: PaystackOptions) {
    this.options = { baseUrl: "https://api.paystack.co", timeoutMs: 10_000, ...options };
  }

  async startTransaction(input: StartTransaction): Promise<{ authorizationUrl: string }> {
    const { status, body } = await this.request<{ authorization_url: string }>("POST", "/transaction/initialize", {
      email: input.email,
      amount: input.amount,
      currency: input.currency,
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: input.metadata,
    });
    const url = body.data?.authorization_url;
    if (status !== 200 || !body.status || !url) {
      throw new PaymentGatewayError(`Paystack did not start the transaction: ${status} ${body.message ?? ""}`.trim());
    }
    return { authorizationUrl: url };
  }

  async fetchTransaction(reference: string): Promise<ProviderTransaction | null> {
    const { status, body } = await this.request<PaystackTransactionData>(
      "GET",
      `/transaction/verify/${encodeURIComponent(reference)}`,
    );
    // Paystack answers an unknown reference with 400 (or 404) "Transaction reference not found".
    if ((status === 400 || status === 404) && /not found/i.test(body.message ?? "")) return null;
    const data = body.data;
    if (status !== 200 || !body.status || !data) {
      throw new PaymentGatewayError(`Paystack did not verify the transaction: ${status} ${body.message ?? ""}`.trim());
    }
    const paidAt = data.paid_at ?? data.paidAt ?? null;
    return {
      reference: data.reference,
      status: data.status,
      amount: data.amount,
      currency: data.currency,
      paidAt: paidAt ? new Date(paidAt) : null,
      channel: data.channel ?? null,
    };
  }

  private async request<T>(method: string, path: string, payload?: unknown) {
    let response: Response;
    try {
      response = await fetch(`${this.options.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.options.secretKey}`,
          ...(payload ? { "Content-Type": "application/json" } : {}),
        },
        body: payload ? JSON.stringify(payload) : undefined,
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch (error) {
      throw new PaymentGatewayError("Could not reach Paystack", { cause: error });
    }
    const body = (await response.json().catch(() => ({}))) as PaystackEnvelope<T>;
    return { status: response.status, body };
  }
}
