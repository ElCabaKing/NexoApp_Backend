import { INVITATION_HTML, INVITATION_TEXT } from './invitation-email.js';

export interface TemplateContent {
  subject: string;
  html: string;
  text: string;
}

export interface TemplateDefinition {
  key: string;
  placeholders: readonly string[];
  /** Placeholders that must appear in both the html and the text body. */
  required: readonly string[];
  defaults: TemplateContent;
}

export const INVITATION_TEMPLATE: TemplateDefinition = {
  key: 'invitation',
  placeholders: ['inviteUrl', 'appName', 'inviterName', 'expiresAt', 'appUrl'],
  required: ['inviteUrl'],
  defaults: {
    subject: '{{inviterName}} te invitó a {{appName}}',
    html: INVITATION_HTML,
    text: INVITATION_TEXT,
  },
};

export const TEMPLATES: readonly TemplateDefinition[] = [INVITATION_TEMPLATE];

const dateFormat = new Intl.DateTimeFormat('es', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export const formatExpiry = (date: Date) => `${dateFormat.format(date)} (UTC)`;
