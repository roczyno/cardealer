import type { Logger } from "../logger.ts";
import type { EmailSender } from "../ports/email-sender.ts";
import type { RenderedEmail } from "./layout.ts";

/**
 * Returns a function that hands an email to the sender without waiting for delivery (failures are
 * logged), so response times do not depend on delivery or reveal whether an email is registered.
 */
export function emailDelivery({ email, logger }: { email: EmailSender; logger: Logger }) {
  return (to: string, rendered: RenderedEmail): void => {
    email.send({ to, ...rendered }).catch((error: unknown) => {
      logger.error({ err: error, subject: rendered.subject }, "email delivery failed");
    });
  };
}
