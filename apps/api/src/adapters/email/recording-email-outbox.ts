import type { EmailSender, OutgoingEmail } from "../../ports/email-sender.ts";

/** Keeps every email in memory instead of sending it. For tests and the e2e server. */
export class RecordingEmailOutbox implements EmailSender {
  readonly sent: OutgoingEmail[] = [];

  async send(email: OutgoingEmail): Promise<void> {
    this.sent.push({ ...email });
  }

  /** The most recent email sent to `address` (case-insensitive), if any. */
  lastTo(address: string): OutgoingEmail | undefined {
    const wanted = address.toLowerCase();
    return this.sent.findLast((email) => email.to.toLowerCase() === wanted);
  }

  clear(): void {
    this.sent.length = 0;
  }
}
