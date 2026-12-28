import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PasswordService } from '../auth/password.service.js';
import { SessionsService, type Session } from '../auth/sessions.service.js';
import { Clock } from '../clock/clock.js';
import { isUniqueViolation } from '../common/database.js';
import { hashToken, randomToken } from '../common/token.js';
import { AppConfig } from '../config/env.js';
import { EmailTemplatesService } from '../email/email-templates.service.js';
import { formatExpiry, INVITATION_TEMPLATE } from '../email/template-definitions.js';
import type { Invitation } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UserView } from '../users/user.view.js';
import { INVITATION_TTL_MS } from './invitation-ttl.js';
import { TERMS_VERSION } from './terms.js';
import type { AcceptInvitationDto } from './invitations.dto.js';

// One message for unknown, used, revoked and expired tokens.
const invalidToken = () => new BadRequestException('Invalid or expired invitation');
const closed = () =>
  new ConflictException('The invitation was accepted, revoked or resent meanwhile');

const outdatedTerms = () =>
  new ConflictException({
    statusCode: 409,
    code: 'TERMS_OUTDATED',
    message: 'The terms have changed. Show and accept the current version.',
  });

/** The condition for an invitation that was neither used nor withdrawn. */
const OPEN = { acceptedAt: null, revokedAt: null };

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly templates: EmailTemplatesService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  async list() {
    const invitations = await this.prisma.invitation.findMany({ orderBy: { createdAt: 'desc' } });
    return invitations.map((invitation) => this.view(invitation));
  }

  async create(email: string, admin: UserView) {
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException('That email already has an account');
    }
    const token = randomToken();
    const now = this.clock.now();
    try {
      const [, invitation] = await this.prisma.$transaction([
        // An expired invitation must not block a new one.
        this.prisma.invitation.updateMany({
          where: { email, ...OPEN, expiresAt: { lte: now } },
          data: { revokedAt: now },
        }),
        this.prisma.invitation.create({
          data: { email, createdById: admin.id, createdAt: now, ...this.credentials(token) },
        }),
      ]);
      return this.send(invitation, token, admin);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw new ConflictException('There is already an open invitation for that email');
    }
  }

  /** Issues a new token, which replaces the previous one unless the send fails. */
  async resend(id: string, admin: UserView) {
    const previous = await this.find(id);
    const token = randomToken();
    const credentials = this.credentials(token);
    const { count } = await this.prisma.invitation.updateMany({
      where: { id, tokenHash: previous.tokenHash, ...OPEN },
      data: { ...credentials, deliveryStatus: 'PENDING', deliveryError: null },
    });
    if (!count) throw closed();
    return this.send({ ...previous, ...credentials }, token, admin, previous);
  }

  async revoke(id: string): Promise<void> {
    await this.find(id);
    const { count } = await this.prisma.invitation.updateMany({
      where: { id, ...OPEN },
      data: { revokedAt: this.clock.now() },
    });
    // Revoking twice is fine; an accepted invitation cannot be revoked.
    if (!count && (await this.find(id)).acceptedAt) throw closed();
  }

  async info(token: string) {
    const { email, expiresAt } = await this.findUsable(token);
    return { email, expiresAt };
  }

  /** Consumes the invitation, creates the member and signs them in: all or nothing. */
  async accept(input: AcceptInvitationDto): Promise<Session> {
    const { token, displayName, password, termsVersion } = input;
    if (termsVersion !== TERMS_VERSION) throw outdatedTerms();
    // Checked first so that junk tokens never cost an Argon2 hash.
    const { id, email } = await this.findUsable(token);
    const passwordHash = await this.passwords.hash(password);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = this.clock.now();
        // The conditional update is the single-use guarantee under concurrency.
        const { count } = await tx.invitation.updateMany({
          where: { id, tokenHash: hashToken(token), ...OPEN, expiresAt: { gt: now } },
          data: { acceptedAt: now },
        });
        if (!count) throw invalidToken();
        const user = await tx.user.create({
          data: { email, displayName, passwordHash, termsVersion, termsAcceptedAt: now },
        });
        return this.sessions.start(user, tx);
      });
    } catch (error) {
      throw isUniqueViolation(error) ? invalidToken() : error;
    }
  }

  private credentials(token: string) {
    return {
      tokenHash: hashToken(token),
      expiresAt: new Date(this.clock.now().getTime() + INVITATION_TTL_MS),
    };
  }

  private async find(id: string): Promise<Invitation> {
    const invitation = await this.prisma.invitation.findUnique({ where: { id } });
    if (!invitation) throw new NotFoundException('Invitation not found');
    return invitation;
  }

  private async findUsable(token: string): Promise<Invitation> {
    const invitation = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!invitation || this.status(invitation) !== 'pending') throw invalidToken();
    return invitation;
  }

  /** `previous` holds the credentials to go back to if the send fails. */
  private async send(
    invitation: Invitation,
    token: string,
    admin: UserView,
    previous?: Invitation,
  ) {
    const { id, tokenHash, email, expiresAt } = invitation;
    const result = await this.templates.deliver(INVITATION_TEMPLATE.key, email, {
      // In the fragment, so the token never reaches server logs.
      inviteUrl: `${this.config.frontendUrl}/invite#token=${token}`,
      appUrl: this.config.frontendUrl,
      appName: this.config.appName,
      inviterName: admin.displayName,
      expiresAt: formatExpiry(expiresAt),
    });
    // Matching the token keeps a slow send from overwriting a newer resend.
    await this.prisma.invitation.updateMany({
      where: { id, tokenHash },
      data:
        result.delivery === 'sent'
          ? { deliveryStatus: 'SENT', deliveryError: null, lastSentAt: this.clock.now() }
          : {
              deliveryStatus: 'FAILED',
              deliveryError: result.error,
              tokenHash: previous?.tokenHash,
              expiresAt: previous?.expiresAt,
            },
    });
    return this.view(await this.find(id));
  }

  private status({ acceptedAt, revokedAt, expiresAt }: Invitation) {
    if (acceptedAt) return 'accepted';
    if (revokedAt) return 'revoked';
    return expiresAt <= this.clock.now() ? 'expired' : 'pending';
  }

  /** What the admin sees: never the token or its hash. */
  private view(invitation: Invitation) {
    const { id, email, createdAt, expiresAt, deliveryStatus, lastSentAt, deliveryError } =
      invitation;
    return {
      id,
      email,
      status: this.status(invitation),
      createdAt,
      expiresAt,
      delivery: { status: deliveryStatus.toLowerCase(), lastSentAt, error: deliveryError },
    };
  }
}
