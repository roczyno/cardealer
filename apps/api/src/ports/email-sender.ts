export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Sends transactional email. Adapters: console (development), recording outbox (tests). */
export interface EmailSender {
  send(email: OutgoingEmail): Promise<void>;
}
