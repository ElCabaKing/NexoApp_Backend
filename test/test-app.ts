import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { Clock } from '../src/clock/clock.js';
import { loadConfig } from '../src/config/env.js';
import { EmailSender, type EmailMessage } from '../src/email/email-sender.js';
import { TERMS_VERSION } from '../src/invitations/terms.js';
import { Dice } from '../src/tycoon/dice.js';
import { TEST_DATABASE_URL } from './test-database.js';

export const ADMIN = { email: 'admin@example.com', password: 'admin-password-1' };
export const MEMBER_PASSWORD = 'member-password-1';

export class FakeClock extends Clock {
  offsetMs = 0;
  now(): Date {
    return new Date(Date.now() + this.offsetMs);
  }
  advance(seconds: number): void {
    this.offsetMs += seconds * 1000;
  }
}

/** Returns the queued rolls, then zeros. */
export class FakeDice extends Dice {
  private queue: number[] = [];
  next(...rolls: number[]): void {
    this.queue.push(...rolls);
  }
  roll(): number {
    return this.queue.shift() ?? 0;
  }
}

export class FakeEmailSender extends EmailSender {
  readonly sent: EmailMessage[] = [];
  failing = false;
  /** Runs once, while the next message is on its way to the provider. */
  duringNextSend?: () => Promise<unknown>;
  async send(message: EmailMessage): Promise<void> {
    const { failing, duringNextSend } = this;
    this.duringNextSend = undefined;
    await duringNextSend?.();
    if (failing) throw new Error('provider unavailable');
    this.sent.push(message);
  }
  lastToken(): string {
    const token = /invite#token=([\w-]+)/.exec(this.sent.at(-1)?.text ?? '')?.[1];
    if (!token) throw new Error('No invitation link in the last email');
    return token;
  }
}

export async function query(sql: string, values: unknown[] = []) {
  const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(sql, values)).rows;
  } finally {
    await client.end();
  }
}

export async function resetDatabase(): Promise<void> {
  await query(
    'TRUNCATE "User", "RefreshToken", "Invitation", "EmailTemplate", "TycoonPlayer", "Site" CASCADE',
  );
}

let ipCounter = 0;
/** A fresh client address, so unrelated requests do not share a rate limit. */
export const nextIp = () =>
  `10.${(++ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;

export async function createTestApp(env: Record<string, string> = {}, reset = true) {
  if (reset) await resetDatabase();
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: TEST_DATABASE_URL,
    JWT_SECRET: 'test-secret-test-secret-test-secret',
    FRONTEND_URL: 'http://localhost:5173',
    EMAIL_PROVIDER: 'log',
    ADMIN_EMAIL: ADMIN.email,
    ADMIN_PASSWORD: ADMIN.password,
    TRUST_PROXY_HOPS: '1',
    ...env,
  });
  const clock = new FakeClock();
  const mail = new FakeEmailSender();
  const dice = new FakeDice();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.register(config)] })
    .overrideProvider(Clock)
    .useValue(clock)
    .overrideProvider(EmailSender)
    .useValue(mail)
    .overrideProvider(Dice)
    .useValue(dice)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app, config);
  await app.init();
  const server = app.getHttpServer();

  const post = (path: string, body: object = {}) =>
    request(server).post(`/api${path}`).set('X-Forwarded-For', nextIp()).send(body);

  async function login(email: string = ADMIN.email, password: string = ADMIN.password) {
    const res = await post('/auth/login', { email, password }).expect(200);
    return session(res);
  }

  /** Invites, accepts and returns the new member's session. */
  async function createMember(email: string, displayName = 'Member') {
    const admin = await login();
    await post('/admin/invitations', { email }).set(admin.auth).expect(201);
    const res = await post('/auth/accept-invitation', {
      token: mail.lastToken(),
      displayName,
      password: MEMBER_PASSWORD,
      termsVersion: TERMS_VERSION,
    }).expect(200);
    return session(res);
  }

  return { app, server, clock, mail, dice, post, login, createMember, close: () => app.close() };
}

export function session(res: request.Response) {
  const header = res.headers['set-cookie'] as unknown as string[];
  return {
    accessToken: res.body.accessToken as string,
    user: res.body.user as { id: string; email: string; displayName: string; role: string },
    auth: { Authorization: `Bearer ${res.body.accessToken}` },
    setCookie: header[0],
    cookie: header[0].split(';')[0],
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;
