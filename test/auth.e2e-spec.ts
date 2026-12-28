import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { ADMIN, createTestApp, nextIp, query, session, type TestApp } from './test-app.js';

describe('auth', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await createTestApp();
  });
  afterEach(() => t.close());

  const me = (auth: Record<string, string>) => request(t.server).get('/api/auth/me').set(auth);
  const refresh = (cookie: string) => t.post('/auth/refresh').set('Cookie', cookie);

  describe('admin bootstrap', () => {
    it('creates one admin and never resets or duplicates it', async () => {
      await t.close();
      t = await createTestApp({ ADMIN_PASSWORD: 'another-password' }, false);
      await t.login(ADMIN.email, ADMIN.password);
      await t.close();
      t = await createTestApp({ ADMIN_EMAIL: 'second@example.com' }, false);
      expect(await query('SELECT email FROM "User"')).toEqual([{ email: ADMIN.email }]);
    });

    it('is limited to a single admin by the database', async () => {
      await expect(
        query(`INSERT INTO "User" (id, email, "displayName", "passwordHash", role)
               VALUES (gen_random_uuid(), 'x@example.com', 'X', 'x', 'ADMIN')`),
      ).rejects.toThrow('User_single_admin');
    });

    it('stores an argon2id hash', async () => {
      const [row] = await query('SELECT "passwordHash" FROM "User"');
      expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    });
  });

  describe('login', () => {
    it('returns a token and user, and sets a locked-down refresh cookie', async () => {
      const res = await t
        .post('/auth/login', { email: ' ADMIN@Example.com ', password: ADMIN.password })
        .expect(200);
      expect(res.body).toEqual({
        accessToken: expect.any(String),
        user: { id: expect.any(String), email: ADMIN.email, displayName: 'Admin', role: 'ADMIN' },
      });
      const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Strict');
      expect(cookie).toContain('Path=/api/auth;');
      expect(cookie).not.toContain('Secure');
    });

    it('marks the cookie Secure in production', async () => {
      await t.close();
      t = await createTestApp({
        NODE_ENV: 'production',
        EMAIL_PROVIDER: 'brevo',
        BREVO_API_KEY: 'stub',
        EMAIL_FROM: 'no-reply@example.com',
      });
      expect((await t.login()).setCookie).toContain('Secure');
    });

    it('answers identically for an unknown email and a wrong password', async () => {
      const wrong = await t.post('/auth/login', { email: ADMIN.email, password: 'nope-nope-nope' });
      const unknown = await t.post('/auth/login', {
        email: 'who@example.com',
        password: 'nope-nope-nope',
      });
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(unknown.body).toEqual(wrong.body);
    });

    it('rejects a malformed body', async () => {
      await t.post('/auth/login', { email: 'x', password: 1 }).expect(400);
    });
  });

  describe('access token', () => {
    it('is required and validated', async () => {
      await me({}).expect(401);
      await me({ Authorization: 'Bearer garbage' }).expect(401);
      const { user, auth } = await t.login();
      await me(auth).expect(200, user);
    });

    it.each([
      ['another secret', { secret: 'y'.repeat(40), algorithm: 'HS256' as const }],
      [
        'another algorithm',
        { secret: 'test-secret-test-secret-test-secret', algorithm: 'HS384' as const },
      ],
    ])('is rejected when signed with %s', async (_name, options) => {
      const { user } = await t.login();
      const forged = new JwtService().sign({ sub: user.id }, options);
      await me({ Authorization: `Bearer ${forged}` }).expect(401);
    });

    it('stops working, with refresh and login, once the user is deactivated', async () => {
      const { auth, cookie } = await t.login();
      await query('UPDATE "User" SET active = false');
      await me(auth).expect(401);
      await refresh(cookie).expect(401);
      await t.post('/auth/login', ADMIN).expect(401);
    });

    it('reflects the current role, not the one at login', async () => {
      const { auth } = await t.login();
      await query(`UPDATE "User" SET role = 'MEMBER'`);
      await request(t.server).get('/api/admin/invitations').set(auth).expect(403);
    });
  });

  describe('refresh', () => {
    it('rotates the cookie and issues a usable access token', async () => {
      const first = await t.login();
      const res = await refresh(first.cookie).expect(200);
      expect(res.body.user).toEqual(first.user);
      expect((res.headers['set-cookie'] as unknown as string[])[0]).not.toContain(first.cookie);
      await me({ Authorization: `Bearer ${res.body.accessToken}` }).expect(200);
    });

    it('answers a reuse inside the grace period with a retryable 409', async () => {
      const first = await t.login();
      const rotated = await refresh(first.cookie).expect(200);
      t.clock.advance(5);
      const reuse = await refresh(first.cookie).expect(409);
      expect(reuse.body.code).toBe('REFRESH_CONFLICT');
      expect(reuse.headers['set-cookie']).toBeUndefined();
      await refresh((rotated.headers['set-cookie'] as unknown as string[])[0]).expect(200);
    });

    it('recovers when the answer with the new cookie never arrived', async () => {
      const first = await t.login();
      await refresh(first.cookie).expect(200);
      t.clock.advance(11);
      await refresh(first.cookie).expect(200);
      // It can be lost more than once.
      t.clock.advance(11);
      const recovered = session(await refresh(first.cookie).expect(200));
      await refresh(recovered.cookie).expect(200);
    });

    it('revokes the whole family when the replaced successor turns up', async () => {
      const first = await t.login();
      const successor = session(await refresh(first.cookie).expect(200));
      t.clock.advance(11);
      const recovered = session(await refresh(first.cookie).expect(200));
      // Two parties hold tokens of one session: one of them is a thief.
      await refresh(successor.cookie).expect(401);
      await refresh(recovered.cookie).expect(401);
    });

    it('revokes the whole family on the reuse of a token whose successor was used', async () => {
      const first = await t.login();
      const second = session(await refresh(first.cookie).expect(200));
      t.clock.advance(1);
      const third = session(await refresh(second.cookie).expect(200));
      t.clock.advance(11);
      await refresh(first.cookie).expect(401);
      await refresh(third.cookie).expect(401);
    });

    it('does not recover a session that was logged out', async () => {
      const first = await t.login();
      const second = session(await refresh(first.cookie).expect(200));
      await t.post('/auth/logout').set('Cookie', second.cookie).expect(204);
      t.clock.advance(11);
      await refresh(first.cookie).expect(401);
    });

    it('lets exactly one of two simultaneous refreshes rotate', async () => {
      const { cookie } = await t.login();
      const results = await Promise.all([refresh(cookie), refresh(cookie)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await query('SELECT id FROM "RefreshToken"')).toHaveLength(2);
    });

    it('rejects a missing, unknown or expired token', async () => {
      await t.post('/auth/refresh').expect(401);
      await refresh('refresh_token=unknown').expect(401);
      const { cookie } = await t.login();
      t.clock.advance(31 * 24 * 3600);
      await refresh(cookie).expect(401);
    });

    it('stores only a hash of the refresh token', async () => {
      const { cookie } = await t.login();
      const [row] = await query('SELECT "tokenHash" FROM "RefreshToken"');
      expect(cookie).not.toContain(row.tokenHash);
    });
  });

  describe('logout', () => {
    it('revokes the session and clears the cookie', async () => {
      const { cookie } = await t.login();
      const res = await t.post('/auth/logout').set('Cookie', cookie).expect(204);
      expect((res.headers['set-cookie'] as unknown as string[])[0]).toMatch(/refresh_token=;/);
      await refresh(cookie).expect(401);
    });

    it('succeeds without a session', async () => {
      await t.post('/auth/logout').expect(204);
    });
  });

  describe('throttling', () => {
    async function statuses(path: string, body: object, times: number) {
      const ip = nextIp();
      const result: number[] = [];
      for (let i = 0; i < times; i++) {
        const res = await request(t.server)
          .post(`/api${path}`)
          .set('X-Forwarded-For', ip)
          .send(body);
        result.push(res.status);
      }
      return result;
    }

    it('limits login attempts per address and email', async () => {
      const body = { email: ADMIN.email, password: 'wrong-password' };
      expect(await statuses('/auth/login', body, 6)).toEqual([401, 401, 401, 401, 401, 429]);
    });

    it('limits login attempts per address across emails', async () => {
      const ip = nextIp();
      let last = 0;
      for (let i = 0; i < 21; i++) {
        const res = await request(t.server)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: `u${i}@example.com`, password: 'wrong-password' });
        last = res.status;
      }
      expect(last).toBe(429);
    });

    it.each([
      ['/auth/refresh', {}, 30],
      ['/auth/accept-invitation', { token: 'x', displayName: 'X', password: 'long-enough-1' }, 10],
      ['/auth/invitation-info', { token: 'x' }, 10],
    ])('limits %s', async (path, body, limit) => {
      const result = await statuses(path, body, limit + 1);
      expect(result.slice(0, -1)).not.toContain(429);
      expect(result.at(-1)).toBe(429);
    });
  });
});
