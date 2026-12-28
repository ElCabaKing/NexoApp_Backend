import type { TemplateContent, TemplateDefinition } from './template-definitions.js';

const PLACEHOLDER = /\{\{([^{}]*)\}\}/g;
const FIELDS = ['subject', 'html', 'text'] as const;

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);

const namesIn = (source: string) => [...source.matchAll(PLACEHOLDER)].map((m) => m[1].trim());

/** Returns the reasons why the content cannot be saved; empty when valid. */
export function validateTemplate(
  definition: TemplateDefinition,
  content: TemplateContent,
): string[] {
  const errors: string[] = [];
  for (const field of FIELDS) {
    for (const [placeholder, name] of content[field].matchAll(PLACEHOLDER)) {
      if (!definition.placeholders.includes(name.trim())) {
        errors.push(`${field} uses an unknown placeholder: ${placeholder}`);
      }
    }
  }
  for (const name of definition.required) {
    for (const field of ['html', 'text'] as const) {
      if (!namesIn(content[field]).includes(name)) {
        errors.push(`${field} must contain {{${name}}}`);
      }
    }
  }
  return errors;
}

export function renderTemplate(
  content: TemplateContent,
  values: Record<string, string>,
): TemplateContent {
  const fill = (source: string, encode: (value: string) => string) =>
    source.replace(PLACEHOLDER, (match, name: string) =>
      Object.hasOwn(values, name.trim()) ? encode(values[name.trim()]) : match,
    );
  const asIs = (value: string) => value;
  return {
    // Line breaks in a subject could inject mail headers.
    subject: fill(content.subject, asIs).replace(/[\r\n]+/g, ' '),
    html: fill(content.html, escapeHtml),
    text: fill(content.text, asIs),
  };
}
