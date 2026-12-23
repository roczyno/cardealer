import type { Logger } from "../../logger.ts";
import type { EmailSender, OutgoingEmail } from "../../ports/email-sender.ts";

/** Development adapter: logs emails instead of sending them. */
export class ConsoleEmailSender implements EmailSender {
  private readonly logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  async send(email: OutgoingEmail): Promise<void> {
    this.logger.info({ email: { to: email.to, subject: email.subject, text: email.text } }, "email (not sent)");
  }
}
