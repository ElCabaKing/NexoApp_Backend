import request from 'supertest';
import { formatExpiry } from '../src/email/template-definitions.js';
import { INVITATION_TTL_MS } from '../src/invitations/invitation-ttl.js';
import { ADMIN, createTestApp, query, type TestApp } from './test-app.js';

const BASE = '/api/admin/email-templates';
const draft = {
  subject: 'Join {{appName}}',
  html: '<a href="{{inviteUrl}}">{{inviterName}}</a>',
  text: '{{inviterName}}: {{inviteUrl}} until {{expiresAt}}',
};

describe('email templates', () => {
  let t: TestApp;
  let auth: { Authorization: string };
  beforeEach(async () => {
    t = await createTestApp();
    auth = (await t.login()).auth;
  });
  afterEach(() => t.close());

  const get = () => request(t.server).get(`${BASE}/invitation`).set(auth);
  const put = (body: object) => request(t.server).put(`${BASE}/invitation`).set(auth).send(body);

  it('provides a default Spanish invitation template', async () => {
    const res = await request(t.server).get(BASE).set(auth).expect(200);
    expect(res.body).toEqual([
      expect.objectContaining({
        key: 'invitation',
        subject: expect.stringContaining('te invitó'),
        placeholders: ['inviteUrl', 'appName', 'inviterName', 'expiresAt', 'appUrl'],
      }),
    ]);
    expect(res.body[0].html).toContain('{{inviteUrl}}');
    expect(res.body[0].text).toContain('{{inviteUrl}}');
  });

  it('saves an edit, records the author and survives a restart', async () => {
    await put(draft).expect(200);
    await t.close();
    t = await createTestApp({}, false);
    auth = (await t.login()).auth;
    expect((await get().expect(200)).body).toMatchObject(draft);
    const [row] = await query('SELECT "updatedById" FROM "EmailTemplate"');
    expect(row.updatedById).toEqual(expect.any(String));
  });

  it('refreshes a default nobody edited, and never an edited one', async () => {
    const restart = async () => {
      await t.close();
      t = await createTestApp({}, false);
      auth = (await t.login()).auth;
    };
    await query(`UPDATE "EmailTemplate" SET subject = 'Old default'`);
    await restart();
    expect((await get()).body.subject).toContain('te invitó');
    await put(draft).expect(200);
    await restart();
    expect((await get()).body).toMatchObject(draft);
  });

  it('offers a default whose assets and links use the public address', async () => {
    const { body } = await t
      .post('/admin/email-templates/invitation/preview')
      .set(auth)
      .expect(200);
    expect(body.html).toContain('src="http://localhost:5173/email-goyo.png"');
    expect(body.html).toContain('href="http://localhost:5173/terms"');
    expect(body.html + body.text).not.toContain('{{');
  });

  it.each([
    ['no inviteUrl in html', { ...draft, html: '<p>hi</p>' }],
    ['no inviteUrl in text', { ...draft, text: 'hi' }],
    ['an unknown placeholder', { ...draft, subject: '{{password}}' }],
    ['a malformed placeholder', { ...draft, subject: '{{invite-url}}' }],
    ['an empty subject', { ...draft, subject: '' }],
    ['a missing field', { subject: 'x', html: draft.html }],
  ])('refuses to save with %s', async (_name, body) => {
    await put(body).expect(400);
    expect((await get()).body.subject).not.toBe(body.subject);
  });

  it('answers 404 for an unknown key', async () => {
    await request(t.server).get(`${BASE}/nope`).set(auth).expect(404);
    await request(t.server).put(`${BASE}/nope`).set(auth).send(draft).expect(404);
  });

  it('previews an unsaved draft with sample values without saving it', async () => {
    const res = await t
      .post('/admin/email-templates/invitation/preview', draft)
      .set(auth)
      .expect(200);
    expect(res.body.subject).toBe('Join NexoApp');
    expect(res.body.html).toContain('href="http://localhost:5173/invite#token=sample-token"');
    expect((await get()).body.subject).not.toBe(draft.subject);
    await t.post('/admin/email-templates/invitation/preview', { text: 'x' }).set(auth).expect(400);
    await t.post('/admin/email-templates/invitation/preview').set(auth).expect(200);
  });

  it('previews the expiry a real invitation would have', async () => {
    await put(draft).expect(200);
    const preview = await t.post('/admin/email-templates/invitation/preview').set(auth).expect(200);
    const expected = formatExpiry(new Date(t.clock.now().getTime() + INVITATION_TTL_MS));
    // Ignore the minutes, which may change between the two readings.
    const day = expected.split(',')[0];
    expect(preview.body.text).toContain(`until ${day}`);
  });

  it('sends a test email to the admin only, using the saved template', async () => {
    await put(draft).expect(200);
    const res = await t.post('/admin/email-templates/invitation/test').set(auth).expect(200);
    expect(res.body).toEqual({ to: ADMIN.email, delivery: 'sent' });
    expect(t.mail.sent).toEqual([
      expect.objectContaining({ to: ADMIN.email, subject: 'Join NexoApp' }),
    ]);
    t.mail.failing = true;
    const failed = await t.post('/admin/email-templates/invitation/test').set(auth).expect(200);
    expect(failed.body.delivery).toBe('failed');
  });
});
