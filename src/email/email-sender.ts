export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Port for outgoing email. `send` rejects when the message was not accepted. */
export abstract class EmailSender {
  abstract send(message: EmailMessage): Promise<void>;
}
