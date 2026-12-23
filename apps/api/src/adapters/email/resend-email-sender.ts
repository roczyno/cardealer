import type { EmailSender, OutgoingEmail } from "../../ports/email-sender.ts";

export interface ResendOptions {
  apiKey: string;
  /** Sender, e.g. "CarDealer <no-reply@example.com>"; its domain must be verified in Resend. */
  from: string;
  baseUrl?: string;
}

/** Production adapter: sends through the Resend HTTP API (https://resend.com/docs/api-reference/emails/send-email). */
export class ResendEmailSender implements EmailSender {
  private readonly options: Required<ResendOptions>;

  constructor(options: ResendOptions) {
    this.options = { baseUrl: "https://api.resend.com", ...options };
  }

  async send(email: OutgoingEmail): Promise<void> {
    const response = await fetch(`${this.options.baseUrl}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.options.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: this.options.from,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        ...(email.html ? { html: email.html } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 500);
      throw new Error(`Resend rejected the email: ${response.status} ${detail}`);
    }
  }
}
