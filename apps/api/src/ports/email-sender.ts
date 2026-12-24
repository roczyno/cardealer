export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Sends transactional email. Adapters: Resend (production), console (development), recording outbox (tests).
 * Render bodies with the templates in `src/emails/`.
 */
export interface EmailSender {
  send(email: OutgoingEmail): Promise<void>;
}
