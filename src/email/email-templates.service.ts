import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { EmailSender } from './email-sender.js';
import {
  type TemplateContent,
  type TemplateDefinition,
  TEMPLATES,
} from './template-definitions.js';
import { renderTemplate, validateTemplate } from './template-renderer.js';

export type Delivery = { delivery: 'sent'; error: null } | { delivery: 'failed'; error: string };

@Injectable()
export class EmailTemplatesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(EmailTemplatesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: EmailSender,
  ) {}

  /**
   * Inserts missing defaults and refreshes those nobody has edited, so an
   * improved default reaches existing databases. Edited rows are left alone.
   */
  async onApplicationBootstrap(): Promise<void> {
    await this.prisma.emailTemplate.createMany({
      data: TEMPLATES.map(({ key, defaults }) => ({ key, ...defaults })),
      skipDuplicates: true,
    });
    for (const { key, defaults } of TEMPLATES) {
      await this.prisma.emailTemplate.updateMany({
        where: { key, updatedById: null, NOT: { ...defaults } },
        data: defaults,
      });
    }
  }

  list() {
    return Promise.all(TEMPLATES.map(({ key }) => this.get(key)));
  }

  /** Always reads the database, so edits apply to the very next send. */
  async get(key: string) {
    const { placeholders, required } = this.definition(key);
    const row = await this.prisma.emailTemplate.findUniqueOrThrow({ where: { key } });
    const { subject, html, text, updatedAt } = row;
    return {
      key,
      subject,
      html,
      text,
      updatedAt,
      placeholders,
      requiredPlaceholders: required,
    };
  }

  async save(key: string, content: TemplateContent, updatedById: string) {
    this.assertValid(key, content);
    const { subject, html, text } = content;
    await this.prisma.emailTemplate.update({
      where: { key },
      data: { subject, html, text, updatedById },
    });
    return this.get(key);
  }

  /** Renders the saved template overridden by the unsaved draft fields. */
  async preview(key: string, draft: Partial<TemplateContent>, values: Record<string, string>) {
    const stored = await this.get(key);
    const content = {
      subject: draft.subject ?? stored.subject,
      html: draft.html ?? stored.html,
      text: draft.text ?? stored.text,
    };
    this.assertValid(key, content);
    return renderTemplate(content, values);
  }

  /** Renders and sends. A provider failure is reported, not thrown. */
  async deliver(key: string, to: string, values: Record<string, string>): Promise<Delivery> {
    const message = renderTemplate(await this.get(key), values);
    try {
      await this.sender.send({ to, ...message });
      return { delivery: 'sent', error: null };
    } catch (error) {
      const reason = describe(error);
      this.logger.warn(`Sending "${key}" failed: ${reason}`);
      return { delivery: 'failed', error: reason };
    }
  }

  private definition(key: string): TemplateDefinition {
    const definition = TEMPLATES.find((template) => template.key === key);
    if (!definition) throw new NotFoundException('Unknown email template');
    return definition;
  }

  private assertValid(key: string, content: TemplateContent): void {
    const errors = validateTemplate(this.definition(key), content);
    if (errors.length) throw new BadRequestException(errors);
  }
}

// Only the error kind and status: provider messages may echo the content sent.
function describe(error: unknown): string {
  if (!(error instanceof Error)) return 'Error';
  const { statusCode } = error as { statusCode?: number };
  return [error.name, statusCode].filter(Boolean).join(' ');
}
