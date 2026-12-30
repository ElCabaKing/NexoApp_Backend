import request from 'supertest';
import { ADMIN, createTestApp, MEMBER_PASSWORD, nextIp, type TestApp } from './test-app.js';

const MEMBER = 'member@example.com';

describe('site switch', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await createTestApp();
  });
  afterEach(() => t.close());

  const setClosed = (closed: unknown, auth: { Authorization: string }) =>
    request(t.server).put('/api/admin/site').set(auth).send({ closed });
  const refresh = (cookie = '') =>
    request(t.server)
      .post('/api/auth/refresh')
      .set('X-Forwarded-For', nextIp())
      .set('Cookie', cookie);

  it('is open until the admin closes it, and remembers it', async () => {
    const { auth } = await t.login();
    const read = () => request(t.server).get('/api/admin/site').set(auth).expect(200);
    expect((await read()).body).toEqual({ closed: false });
    expect((await setClosed(true, auth).expect(200)).body).toEqual({ closed: true });
    expect((await setClosed(true, auth).expect(200)).body).toEqual({ closed: true });
    expect((await read()).body).toEqual({ closed: true });
    expect((await setClosed(false, auth).expect(200)).body).toEqual({ closed: false });
    expect((await read()).body).toEqual({ closed: false });
  });

  it('is only for the admin and only takes a boolean', async () => {
    const member = await t.createMember(MEMBER);
    await request(t.server).get('/api/admin/site').expect(401);
    await request(t.server).get('/api/admin/site').set(member.auth).expect(403);
    await setClosed(true, member.auth).expect(403);
    const { auth } = await t.login();
    await setClosed('true', auth).expect(400);
    await setClosed(undefined, auth).expect(400);
  });

  it('refuses members everywhere while closed and gives them back their session', async () => {
    const member = await t.createMember(MEMBER);
    const { auth } = await t.login();
    await setClosed(true, auth).expect(200);

    for (const path of ['/auth/me', '/members', '/notifications', '/tycoon']) {
      const res = await request(t.server).get(`/api${path}`).set(member.auth).expect(503);
      expect(res.body.code).toBe('SITE_CLOSED');
    }
    const login = await t.post('/auth/login', { email: MEMBER, password: MEMBER_PASSWORD });
    expect(login.status).toBe(503);
    expect(login.body.code).toBe('SITE_CLOSED');
    expect(login.headers['set-cookie']).toBeUndefined();
    expect((await refresh(member.cookie).expect(503)).body.code).toBe('SITE_CLOSED');

    await setClosed(false, auth).expect(200);
    await request(t.server).get('/api/members').set(member.auth).expect(200);
    await refresh(member.cookie).expect(200);
  });

  it('refuses visitors and invited people while closed', async () => {
    const { auth } = await t.login();
    await t.post('/admin/invitations', { email: MEMBER }).set(auth).expect(201);
    const token = t.mail.lastToken();
    await setClosed(true, auth).expect(200);

    for (const cookie of ['', 'refresh_token=unknown']) {
      expect((await refresh(cookie).expect(503)).body.code).toBe('SITE_CLOSED');
    }
    await t.post('/auth/invitation-info', { token }).expect(503);
    await t
      .post('/auth/accept-invitation', {
        token,
        displayName: 'Bo',
        password: MEMBER_PASSWORD,
        termsVersion: '2026-01-01',
      })
      .expect(503);

    await setClosed(false, auth).expect(200);
    await refresh().expect(401);
    await t.post('/auth/invitation-info', { token }).expect(200);
  });

  it('never locks the admin out', async () => {
    const before = await t.login();
    await setClosed(true, before.auth).expect(200);
    await refresh(before.cookie).expect(200);
    const again = await t.login();
    await request(t.server).get('/api/admin/invitations').set(again.auth).expect(200);
    await setClosed(false, again.auth).expect(200);
  });

  it('keeps answering health checks, logouts and wrong passwords as usual', async () => {
    const member = await t.createMember(MEMBER);
    const { auth } = await t.login();
    await setClosed(true, auth).expect(200);
    await request(t.server).get('/api/health').expect(200);
    await t.post('/auth/login', { email: ADMIN.email, password: 'not-the-password' }).expect(401);
    await t.post('/auth/login', { email: MEMBER, password: 'not-the-password' }).expect(401);
    await t.post('/auth/logout').set('Cookie', member.cookie).expect(204);
    await setClosed(false, auth).expect(200);
    await refresh(member.cookie).expect(401);
  });
});
