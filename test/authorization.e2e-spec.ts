import request from 'supertest';
import { createTestApp, type TestApp } from './test-app.js';

const ID = '00000000-0000-4000-8000-000000000000';

describe('admin routes', () => {
  let t: TestApp;
  let member: { Authorization: string };
  beforeAll(async () => {
    t = await createTestApp();
    member = (await t.createMember('member@example.com')).auth;
  });
  afterAll(() => t.close());

  it.each([
    ['get', '/admin/invitations'],
    ['post', '/admin/invitations'],
    ['post', `/admin/invitations/${ID}/resend`],
    ['delete', `/admin/invitations/${ID}`],
    ['get', '/admin/site'],
    ['put', '/admin/site'],
    ['get', '/admin/email-templates'],
    ['get', '/admin/email-templates/invitation'],
    ['put', '/admin/email-templates/invitation'],
    ['post', '/admin/email-templates/invitation/preview'],
    ['post', '/admin/email-templates/invitation/test'],
  ] as const)('%s %s needs the admin', async (method, path) => {
    await request(t.server)[method](`/api${path}`).expect(401);
    await request(t.server)[method](`/api${path}`).set(member).expect(403);
  });

  it.each(['/auth/me', '/members'])('%s needs authentication', async (path) => {
    await request(t.server).get(`/api${path}`).expect(401);
  });
});
