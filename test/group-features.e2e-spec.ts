import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTestApp, query, type TestApp } from './test-app.js';

type Auth = { Authorization: string };
type Person = { user: { id: string; displayName: string }; auth: Auth };
const HOUR = 3600;

describe('group features', () => {
  let t: TestApp;
  let ana: Person;
  let bob: Person;
  beforeEach(async () => {
    t = await createTestApp();
    ana = await t.createMember('ana@example.com', 'Ana');
    bob = await t.createMember('bob@example.com', 'Bob');
  });
  afterEach(() => t.close());

  const get = async (path: string, who: Person) =>
    (await request(t.server).get(`/api${path}`).set(who.auth).expect(200)).body;
  const post = (path: string, who: Person, body: object = {}) => t.post(path, body).set(who.auth);
  const put = (path: string, who: Person, body: object) =>
    request(t.server).put(`/api${path}`).set(who.auth).send(body);
  const remove = (path: string, who: Person) =>
    request(t.server).delete(`/api${path}`).set(who.auth);
  const named = ({ user }: Person) => ({ id: user.id, displayName: user.displayName });
  const inHours = (hours: number) =>
    new Date(t.clock.now().getTime() + hours * HOUR * 1000).toISOString();
  const event = (over: object = {}) => ({
    id: randomUUID(),
    title: 'Parrillada',
    place: 'Terraza',
    startsAt: inHours(24),
    ...over,
  });
  const poll = (over: object = {}) => ({
    id: randomUUID(),
    question: '¿Qué playa?',
    options: ['Montañita', 'Ayampe'],
    ...over,
  });
  const expense = (over: object = {}) => ({
    id: randomUUID(),
    title: 'Pizza',
    cents: 1001,
    paidById: ana.user.id,
    sharedWith: [ana.user.id, bob.user.id],
    ...over,
  });

  it('are for members with a session only', async () => {
    const admin = await t.login();
    for (const path of [
      '/plans',
      '/expenses',
      '/stats',
      '/notifications',
      '/tycoon/leaderboard',
      '/tycoon/badges',
    ]) {
      await request(t.server).get(`/api${path}`).expect(401);
      await request(t.server).get(`/api${path}`).set(admin.auth).expect(403);
    }
  });

  describe('leaderboard', () => {
    it('orders players by income and shows their best character, not their coins', async () => {
      await get('/tycoon', ana);
      await get('/tycoon', bob);
      const add = (who: Person, character: string, variant: string) =>
        query(
          `WITH u AS (INSERT INTO "TycoonUnit" (id, "userId", character, variant)
             VALUES (gen_random_uuid(), $1, $2, $3))
           INSERT INTO "TycoonDiscovery" VALUES ($1, $2, $3)`,
          [who.user.id, character, variant],
        );
      await add(ana, 'ECL', 'NORMAL');
      await add(bob, 'XX', 'NORMAL');
      await add(bob, 'ECL', 'GEM');
      expect(await get('/tycoon/leaderboard', ana)).toEqual([
        {
          ...named(bob),
          incomePerSecond: 10,
          discovered: 2,
          best: { character: 'ECL', variant: 'GEM' },
        },
        {
          ...named(ana),
          incomePerSecond: 2,
          discovered: 1,
          best: { character: 'ECL', variant: 'NORMAL' },
        },
      ]);
    });

    it('leaves out who never played or was deactivated', async () => {
      await get('/tycoon', bob);
      expect(await get('/tycoon/leaderboard', ana)).toHaveLength(1);
      await query('UPDATE "User" SET active = false WHERE id = $1', [bob.user.id]);
      expect(await get('/tycoon/leaderboard', ana)).toEqual([]);
    });
  });

  describe('events', () => {
    it('are created going, answered by others and cancelled by the creator', async () => {
      const body = event();
      const created = await post('/events', ana, body);
      expect(created.status).toBe(201);
      expect(created.body.events).toEqual([
        {
          id: body.id,
          title: 'Parrillada',
          place: 'Terraza',
          startsAt: body.startsAt,
          createdById: ana.user.id,
          going: [named(ana)],
        },
      ]);
      const path = `/events/${body.id}`;
      for (let i = 0; i < 2; i++) await put(`${path}/attendance`, bob, { going: true }).expect(200);
      expect((await get('/plans', ana)).events[0].going).toHaveLength(2);
      const left = await put(`${path}/attendance`, bob, { going: false }).expect(200);
      expect(left.body.events[0].going).toEqual([named(ana)]);
      await remove(path, bob).expect(403);
      expect((await remove(path, ana).expect(200)).body.events).toEqual([]);
      await remove(path, ana).expect(404);
    });

    it('are not duplicated when the request is repeated', async () => {
      const body = event();
      await post('/events', ana, body).expect(201);
      const again = await post('/events', ana, body).expect(201);
      expect(again.body.events).toHaveLength(1);
    });

    it('are ordered by date and disappear 12 hours after the start', async () => {
      await post('/events', ana, event({ title: 'Later', startsAt: inHours(48) }));
      await post('/events', ana, event({ title: 'Sooner', startsAt: inHours(1) }));
      const titles = async () =>
        ((await get('/plans', ana)).events as { title: string }[]).map(({ title }) => title);
      expect(await titles()).toEqual(['Sooner', 'Later']);
      t.clock.advance(12 * HOUR);
      expect(await titles()).toEqual(['Sooner', 'Later']);
      t.clock.advance(2 * HOUR);
      expect(await titles()).toEqual(['Later']);
    });

    it('need valid details', async () => {
      for (const bad of [
        { startsAt: inHours(-1) },
        { startsAt: 'tomorrow' },
        { title: '  ' },
        { place: 'x'.repeat(81) },
        { id: 'x' },
      ]) {
        await post('/events', ana, event(bad)).expect(400);
      }
      await put(`/events/${randomUUID()}/attendance`, ana, { going: true }).expect(404);
    });
  });

  describe('polls', () => {
    it('count one vote per person, who can change it until the creator closes', async () => {
      const body = poll();
      const [first, second] = (await post('/polls', ana, body).expect(201)).body.polls[0].options;
      expect(first).toMatchObject({ text: 'Montañita', votes: 0 });
      const vote = (who: Person, optionId: string) =>
        put(`/polls/${body.id}/vote`, who, { optionId });
      await vote(ana, first.id).expect(200);
      await vote(bob, first.id).expect(200);
      const { polls } = (await vote(bob, second.id).expect(200)).body;
      expect(polls[0]).toMatchObject({
        closed: false,
        myVote: second.id,
        options: [{ votes: 1 }, { votes: 1 }],
      });
      await post(`/polls/${body.id}/close`, bob).expect(403);
      const closed = await post(`/polls/${body.id}/close`, ana).expect(200);
      expect(closed.body.polls[0]).toMatchObject({ closed: true, myVote: first.id });
      const late = await vote(bob, first.id).expect(409);
      expect(late.body.code).toBe('POLL_CLOSED');
      t.clock.advance(15 * 24 * HOUR);
      expect((await get('/plans', ana)).polls).toEqual([]);
    });

    it('refuse options of another poll and bad questions', async () => {
      const one = poll();
      await post('/polls', ana, one).expect(201);
      const { polls } = (await post('/polls', ana, poll()).expect(201)).body;
      const two = (polls as { id: string; options: { id: string }[] }[]).find(
        ({ id }) => id !== one.id,
      )!;
      await put(`/polls/${one.id}/vote`, ana, { optionId: two.options[0].id }).expect(404);
      for (const options of [['Una'], ['Una', ' '], ['Una', ' Una '], Array(7).fill('x'), 'ab']) {
        await post('/polls', ana, poll({ options })).expect(400);
      }
    });
  });

  describe('expenses', () => {
    it('split every cent and say who owes whom', async () => {
      const body = expense();
      const res = await post('/expenses', bob, body).expect(201);
      const debt = { from: named(bob), to: named(ana), cents: 500 };
      expect(res.body).toMatchObject({ balance: -500, debts: [debt], settlements: [] });
      expect(res.body.expenses).toEqual([
        {
          id: body.id,
          title: 'Pizza',
          cents: 1001,
          paidBy: named(ana),
          people: 2,
          createdById: bob.user.id,
          createdAt: expect.any(String),
        },
      ]);
      expect((await get('/expenses', ana)).balance).toBe(500);
      await post('/expenses', bob, body).expect(201);
      expect((await get('/expenses', ana)).expenses).toHaveLength(1);
      await remove(`/expenses/${body.id}`, ana).expect(403);
      const gone = await remove(`/expenses/${body.id}`, bob).expect(200);
      expect(gone.body).toMatchObject({ balance: 0, debts: [], expenses: [] });
    });

    it('settle a debt once, by one of the two people in it', async () => {
      const cy = await t.createMember('cy@example.com', 'Cy');
      await post('/expenses', ana, expense()).expect(201);
      const settle = (who: Person, over: object = {}) =>
        post('/settlements', who, {
          id: randomUUID(),
          fromId: bob.user.id,
          toId: ana.user.id,
          cents: 500,
          ...over,
        });
      await settle(cy).expect(403);
      expect((await settle(bob, { cents: 499 }).expect(409)).body.code).toBe('DEBT_CHANGED');
      const both = await Promise.all([settle(ana), settle(bob)]);
      expect(both.map(({ status }) => status).sort()).toEqual([201, 409]);
      const after = await get('/expenses', bob);
      expect(after).toMatchObject({ balance: 0, debts: [] });
      expect(after.settlements).toHaveLength(1);
      const [{ id, createdById }] = after.settlements;
      const [creator, other] = createdById === ana.user.id ? [ana, bob] : [bob, ana];
      await remove(`/settlements/${id}`, other).expect(403);
      await remove(`/settlements/${id}`, creator).expect(200);
      expect((await get('/expenses', bob)).balance).toBe(-500);
    });

    it('can be settled again after a repeated request', async () => {
      await post('/expenses', ana, expense()).expect(201);
      const body = { id: randomUUID(), fromId: bob.user.id, toId: ana.user.id, cents: 500 };
      await post('/settlements', bob, body).expect(201);
      const again = await post('/settlements', bob, body).expect(201);
      expect(again.body.settlements).toHaveLength(1);
    });

    it('need valid amounts and people of the app', async () => {
      const admin = await t.login();
      const id = ana.user.id;
      for (const bad of [
        { cents: 0 },
        { cents: 10.5 },
        { cents: 100_000_01 },
        { sharedWith: [] },
        { sharedWith: [id, id] },
        { sharedWith: [id, randomUUID()] },
        { paidById: admin.user.id },
      ]) {
        await post('/expenses', ana, expense(bad)).expect(400);
      }
    });
  });

  it('sums up the group', async () => {
    const plan = event();
    await post('/events', ana, plan);
    await put(`/events/${plan.id}/attendance`, bob, { going: true });
    const question = poll();
    const { polls } = (await post('/polls', ana, question)).body;
    await put(`/polls/${question.id}/vote`, bob, { optionId: polls[0].options[0].id });
    await post('/expenses', ana, expense());
    expect(await get('/stats', bob)).toEqual({
      spentCents: 1001,
      events: 1,
      votes: 1,
      people: [
        { ...named(ana), paidCents: 1001, events: 1 },
        { ...named(bob), paidCents: 0, events: 1 },
      ],
    });
  });

  describe('notifications', () => {
    it('tell the others, not oneself, and stay read', async () => {
      await post('/events', ana, event());
      await post('/polls', ana, poll());
      expect(await get('/notifications', ana)).toEqual({ unread: 0, items: [] });
      const { unread, items } = await get('/notifications', bob);
      expect(unread).toBe(2);
      expect(items).toEqual([
        expect.objectContaining({
          kind: 'POLL',
          actor: 'Ana',
          subject: '¿Qué playa?',
          read: false,
        }),
        expect.objectContaining({ kind: 'EVENT', actor: 'Ana', subject: 'Parrillada' }),
      ]);
      t.clock.advance(1);
      await post('/events', ana, event());
      // The third one arrived after the list was shown.
      const read = await post('/notifications/read', bob, { upTo: items[0].createdAt }).expect(200);
      expect(read.body.unread).toBe(1);
      expect(read.body.items[1].read).toBe(true);
    });

    it('about money only reach the people in it', async () => {
      const cy = await t.createMember('cy@example.com', 'Cy');
      await post('/expenses', ana, expense());
      await post('/settlements', ana, {
        id: randomUUID(),
        fromId: bob.user.id,
        toId: ana.user.id,
        cents: 500,
      }).expect(201);
      expect((await get('/notifications', cy)).unread).toBe(0);
      const { items } = (await get('/notifications', bob)) as { items: { kind: string }[] };
      const kinds = items.map(({ kind }) => kind);
      expect(kinds.sort()).toEqual(['EXPENSE', 'SETTLEMENT']);
    });

    it('are not repeated with a repeated request', async () => {
      const body = event();
      await post('/events', ana, body);
      await post('/events', ana, body);
      expect((await get('/notifications', bob)).unread).toBe(1);
    });
  });
});
