import request from 'supertest';
import { createTestApp, query, type TestApp } from './test-app.js';

describe('members', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await createTestApp();
  });
  afterEach(() => t.close());

  const list = (auth: { Authorization: string }) =>
    request(t.server).get('/api/members').set(auth).expect(200);

  it('includes everyone who accepted an invitation, without further steps', async () => {
    const admin = await t.login();
    expect((await list(admin.auth)).body).toEqual([]);
    const ana = await t.createMember('ana@example.com', 'Ana');
    const bob = await t.createMember('bob@example.com', 'Bob');
    // Neither emails nor the admin account, for members and admin alike.
    const expected = [
      { id: ana.user.id, displayName: 'Ana' },
      { id: bob.user.id, displayName: 'Bob' },
    ];
    expect((await list(ana.auth)).body).toEqual(expected);
    expect((await list(admin.auth)).body).toEqual(expected);
  });

  it('leaves out deactivated accounts', async () => {
    const ana = await t.createMember('ana@example.com', 'Ana');
    await t.createMember('bob@example.com', 'Bob');
    await query(`UPDATE "User" SET active = false WHERE email = 'bob@example.com'`);
    expect((await list(ana.auth)).body).toEqual([{ id: ana.user.id, displayName: 'Ana' }]);
  });
});
