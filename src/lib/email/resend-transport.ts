import type { EmailMessage, EmailTransport } from "@/lib/email/email-transport";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const SEND_TIMEOUT_MS = 10_000;

export class ResendTransport implements EmailTransport {
  constructor(
    private readonly apiKey: string,
    private readonly from: string
  ) {}

  async send(message: EmailMessage): Promise<void> {
    // One fresh signal per send (the transport instance is cached per
    // process). It bounds the request and the error-body read below.
    const signal = AbortSignal.timeout(SEND_TIMEOUT_MS);
    const response = await fetch(RESEND_ENDPOINT, {
      signal,
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      // Never include the message body here — it carries the raw token.
      throw new Error(
        `Resend request failed (${response.status}): ${body.slice(0, 500)}`
      );
    }
  }
}
