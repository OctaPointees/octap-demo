import "server-only";

import nodemailer, { type Transporter } from "nodemailer";

import { getEmailEnv } from "@/lib/env";

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type SendResult =
  | { status: "sent"; providerId: string | null }
  | { status: "logged" }
  | { status: "failed"; error: string };

let transport: Transporter | null = null;
let transportUser: string | null = null;

/**
 * Sends one email from the store's Gmail account over SMTP (smtp.gmail.com:465, TLS), signed in with
 * a Google app password. Without `GMAIL_USER` and `GMAIL_APP_PASSWORD` nothing is sent: the result is
 * `logged`, and the store keeps the email so the demo still shows it. Never throws.
 *
 * SMTP has no idempotency key: the caller makes sure each email is sent once (`customer_emails`).
 */
export async function sendEmail(email: OutgoingEmail): Promise<SendResult> {
  const env = getEmailEnv();
  if (!env) return { status: "logged" };
  try {
    if (!transport || transportUser !== env.user) {
      transport = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user: env.user, pass: env.appPassword },
      });
      transportUser = env.user;
    }
    const info = await transport.sendMail({
      from: env.from,
      to: email.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
    return { status: "sent", providerId: info.messageId ?? null };
  } catch (error) {
    // nodemailer's message never contains the password
    return { status: "failed", error: error instanceof Error ? error.message : String(error) };
  }
}
