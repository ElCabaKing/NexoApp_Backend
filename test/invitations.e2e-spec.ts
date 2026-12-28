import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { TERMS_VERSION } from '../src/invitations/terms.js';
import { ADMIN, createTestApp, MEMBER_PASSWORD, query, session, type TestApp } from './test-app.js';

const EMAIL = 'friend@example.com';
const HOURS_72 = 72 * 3600;

describe('invitations', () => {
  let t: TestApp;
  let auth: { Authorization: string };
  beforeEach(async () => {
    t = await createTestApp();
    auth = (await t.login()).auth;
  });
  afterEach(() => t.close());

  const invite = (email = EMAIL) => t.post('/admin/invitations', { email }).set(auth);
  const list = async () =>
    (await request(t.server).get('/api/admin/invitations').set(auth).expect(200)).body as {
      email: string;
      status: string;
      expiresAt: string;
      delivery: { status: string };
    }[];
  const resend = (id: string) => t.post(`/admin/invitations/${id}/resend`).set(auth);
  const revoke = (id: string) => request(t.server).delete(`/api/admin/invitations/${id}`).set(auth);
  const info = (token: string) => t.post('/auth/invitation-info', { token });
  const accept = (token: string, extra: object = {}) =>
    t.post('/auth/accept-invitation', {
      token,
      displayName: 'Friend',
      termsVersion: TERMS_VERSION,
      password: MEMBER_PASSWORD,
      ...extra,
    });

  it('sends a link with the token in the fragment and never exposes it', async () => {
    const res = await invite(' Friend@Example.com ').expect(201);
    const token = t.mail.lastToken();
    expect(res.body).toEqual({
      id: expect.any(String),
      email: EMAIL,
      status: 'pending',
      createdAt: expect.any(String),
      expiresAt: expect.any(String),
      delivery: { status: 'sent', lastSentAt: expect.any(String), error: null },
    });
    expect(t.mail.sent[0].to).toBe(EMAIL);
    expect(t.mail.sent[0].text).toContain(`http://localhost:5173/invite#token=${token}`);
    const [row] = await query('SELECT * FROM "Invitation"');
    expect(JSON.stringify(row)).not.toContain(token);
    const listed = JSON.stringify(await list());
    expect(listed).not.toContain(token);
    expect(listed).not.toContain(row.tokenHash);
  });

  it('refuses a second open invitation, a registered email and a bad address', async () => {
    await invite().expect(201);
    await invite().expect(409);
    await invite(ADMIN.email).expect(409);
    await invite('nope').expect(400);
  });

  it('creates only one invitation under concurrent requests', async () => {
    const results = await Promise.all([invite(), invite()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('allows a new invitation once the old one expired', async () => {
    await invite().expect(201);
    t.clock.advance(HOURS_72 + 1);
    await invite().expect(201);
  });

  it('reports pending, accepted, revoked and expired', async () => {
    await invite('expired@example.com').expect(201);
    t.clock.advance(HOURS_72 + 1);
    await invite('accepted@example.com').expect(201);
    await accept(t.mail.lastToken()).expect(200);
    const revoked = await invite('revoked@example.com').expect(201);
    await revoke(revoked.body.id).expect(204);
    await invite('pending@example.com').expect(201);
    const statuses = Object.fromEntries((await list()).map((i) => [i.email, i.status]));
    expect(statuses).toEqual({
      'expired@example.com': 'expired',
      'accepted@example.com': 'accepted',
      'revoked@example.com': 'revoked',
      'pending@example.com': 'pending',
    });
  });

  describe('acceptance', () => {
    it('shows who the token is for, then creates a logged-in member', async () => {
      await invite().expect(201);
      const token = t.mail.lastToken();
      await info(token).expect(200, { email: EMAIL, expiresAt: (await list())[0].expiresAt });
      const res = await accept(token).expect(200);
      expect(res.body.user).toEqual({
        id: expect.any(String),
        email: EMAIL,
        displayName: 'Friend',
        role: 'MEMBER',
      });
      const member = session(res);
      expect(member.setCookie).toContain('HttpOnly');
      await request(t.server).get('/api/auth/me').set(member.auth).expect(200);
      await t.post('/auth/refresh').set('Cookie', member.cookie).expect(200);
      await t.login(EMAIL, MEMBER_PASSWORD);
    });

    it('rejects extra fields and weak input', async () => {
      await invite().expect(201);
      const token = t.mail.lastToken();
      await accept(token, { role: 'ADMIN' }).expect(400);
      await accept(token, { email: 'other@example.com' }).expect(400);
      await accept(token, { password: 'short' }).expect(400);
      await accept(token, { displayName: '   ' }).expect(400);
      await accept(token).expect(200);
    });

    it('gives the same error for unknown, used, revoked and expired tokens', async () => {
      const unknown = await info('unknown').expect(400);
      await invite().expect(201);
      const used = t.mail.lastToken();
      await accept(used).expect(200);
      const revoked = await invite('b@example.com').expect(201);
      const revokedToken = t.mail.lastToken();
      await revoke(revoked.body.id).expect(204);
      await invite('c@example.com').expect(201);
      const expired = t.mail.lastToken();
      t.clock.advance(HOURS_72 + 1);
      for (const token of ['unknown', used, revokedToken, expired]) {
        expect((await info(token).expect(400)).body).toEqual(unknown.body);
        expect((await accept(token).expect(400)).body).toEqual(unknown.body);
      }
    });

    it('leaves the invitation usable when the session cannot be opened', async () => {
      await invite().expect(201);
      const token = t.mail.lastToken();
      const jwt = t.app.get(JwtService, { strict: false });
      vi.spyOn(jwt, 'signAsync').mockRejectedValueOnce(new Error('unavailable'));
      await accept(token).expect(500);
      expect(await query('SELECT id FROM "User" WHERE email = $1', [EMAIL])).toHaveLength(0);
      await accept(token).expect(200);
    });

    it('lets exactly one of two concurrent accepts win', async () => {
      await invite().expect(201);
      const token = t.mail.lastToken();
      const results = await Promise.all([accept(token), accept(token)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
      expect(await query('SELECT id FROM "User" WHERE email = $1', [EMAIL])).toHaveLength(1);
    });
  });

  describe('resend and revoke', () => {
    it('resend replaces the token and renews an expired invitation', async () => {
      const { body } = await invite().expect(201);
      const old = t.mail.lastToken();
      t.clock.advance(HOURS_72 + 1);
      const res = await resend(body.id).expect(200);
      expect(res.body.status).toBe('pending');
      await info(old).expect(400);
      await info(t.mail.lastToken()).expect(200);
    });

    it('keeps the previous link working when the resend fails', async () => {
      const { body } = await invite().expect(201);
      const old = t.mail.lastToken();
      t.mail.failing = true;
      const res = await resend(body.id).expect(200);
      expect(res.body.delivery.status).toBe('failed');
      expect(res.body.expiresAt).toBe(body.expiresAt);
      await info(old).expect(200);
    });

    it('reports the resend whose link works when two overlap', async () => {
      const { body } = await invite().expect(201);
      t.mail.duringNextSend = async () => {
        t.mail.failing = true;
        await resend(body.id).expect(200);
        t.mail.failing = false;
      };
      const res = await resend(body.id).expect(200);
      expect(res.body.delivery).toMatchObject({ status: 'sent', error: null });
      await info(t.mail.lastToken()).expect(200);
    });

    it('cannot resend or revoke what is closed or missing', async () => {
      const accepted = await invite().expect(201);
      await accept(t.mail.lastToken()).expect(200);
      await resend(accepted.body.id).expect(409);
      await revoke(accepted.body.id).expect(409);
      const revoked = await invite('b@example.com').expect(201);
      await revoke(revoked.body.id).expect(204);
      await resend(revoked.body.id).expect(409);
      await revoke('00000000-0000-4000-8000-000000000000').expect(404);
      await resend('not-a-uuid').expect(404);
    });
  });

  it('keeps the invitation when sending fails and can resend it', async () => {
    t.mail.failing = true;
    const res = await invite().expect(201);
    expect(res.body.delivery).toEqual({ status: 'failed', lastSentAt: null, error: 'Error' });
    expect((await list())[0].delivery.status).toBe('failed');
    t.mail.failing = false;
    const again = await resend(res.body.id).expect(200);
    expect(again.body.delivery).toMatchObject({ status: 'sent', error: null });
  });

  it('applies a template edit to the next send without a restart', async () => {
    const template = (subject: string) =>
      request(t.server)
        .put('/api/admin/email-templates/invitation')
        .set(auth)
        .send({ subject, html: '{{inviteUrl}}', text: '{{inviteUrl}}' })
        .expect(200);
    await template('First');
    await invite('a@example.com').expect(201);
    await template('Second');
    await invite('b@example.com').expect(201);
    expect(t.mail.sent.map((m) => m.subject)).toEqual(['First', 'Second']);
  });

  it('records which terms were accepted and when, and requires the current ones', async () => {
    const admin = await t.login();
    await t.post('/admin/invitations', { email: 'terms@example.com' }).set(admin.auth).expect(201);
    const body = { token: t.mail.lastToken(), displayName: 'Terms', password: MEMBER_PASSWORD };
    await t.post('/auth/accept-invitation', body).expect(400);
    const outdated = await t
      .post('/auth/accept-invitation', { ...body, termsVersion: '2000-01-01' })
      .expect(409);
    expect(outdated.body.code).toBe('TERMS_OUTDATED');
    // Neither attempt used up the invitation.
    await t.post('/auth/accept-invitation', { ...body, termsVersion: TERMS_VERSION }).expect(200);
    const [row] = await query(
      `SELECT "termsVersion", "termsAcceptedAt" FROM "User" WHERE email = 'terms@example.com'`,
    );
    expect(row).toEqual({ termsVersion: TERMS_VERSION, termsAcceptedAt: expect.any(Date) });
  });
});
