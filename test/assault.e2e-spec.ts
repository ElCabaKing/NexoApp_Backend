import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTestApp, query, type TestApp } from './test-app.js';

type Person = Awaited<ReturnType<TestApp['createMember']>>;
const DAY = 24 * 3600;
// The first beats the second, attacking or defending; see the first test that uses them.
const STRONG = ['EMAFAKE', 'BRYESTER', 'GOYO'];
const WEAK = ['GHOST', 'XX', 'ECL'];

describe('Asalto a la guarida', () => {
  let t: TestApp;
  let ana: Person;
  let bob: Person;
  beforeEach(async () => {
    t = await createTestApp();
    ana = await t.createMember('ana@example.com', 'Ana');
    bob = await t.createMember('bob@example.com', 'Bob');
  });
  afterEach(() => t.close());

  const get = (who: Person, path = '') =>
    request(t.server).get(`/api/assault${path}`).set(who.auth);
  const state = async (who: Person) => (await get(who).expect(200)).body;
  /** Gives versions, like "ECL:GOLD", as Nexo Tycoon would. */
  const discover = async (who: Person, versions: string[]) => {
    await request(t.server).get('/api/tycoon').set(who.auth).expect(200);
    for (const [character, variant = 'NORMAL'] of versions.map((one) => one.split(':'))) {
      await query(
        'INSERT INTO "TycoonDiscovery" ("userId", character, variant) VALUES ($1, $2, $3)',
        [who.user.id, character, variant],
      );
    }
  };
  const defend = (who: Person, team: unknown) =>
    request(t.server).put('/api/assault/defense').set(who.auth).send({ team });
  const ready = async (who: Person, team: string[]) => {
    await discover(who, [...STRONG, ...WEAK]);
    await defend(who, team).expect(200);
  };
  const attack = (who: Person, rival: Person, team: unknown, id: string = randomUUID()) =>
    t.post('/assault/battles', { id, rivalId: rival.user.id, team }).set(who.auth);

  it('lets fight every character ever obtained, in its best version', async () => {
    await discover(ana, ['ECL', 'ECL:GEM', 'ECL:GOLD', 'GOYO']);
    const { roster, defense, rivals, attacksLeft } = await state(ana);
    expect(roster).toEqual([
      expect.objectContaining({ character: 'ECL', variant: 'GEM' }),
      expect.objectContaining({ character: 'GOYO', variant: 'NORMAL' }),
    ]);
    expect(roster[0].hp).toBeGreaterThan(0);
    expect({ defense, rivals, attacksLeft }).toEqual({ defense: null, rivals: [], attacksLeft: 3 });
  });

  it('takes only teams of three different characters already obtained', async () => {
    await discover(ana, ['ECL', 'XX', 'GHOST']);
    for (const team of [
      undefined,
      'ECL',
      ['ECL', 'XX'],
      ['ECL', 'ECL', 'XX'],
      ['ECL', 'XX', 'NOPE'],
    ]) {
      await defend(ana, team).expect(400);
    }
    expect((await defend(ana, ['ECL', 'XX', 'GOYO']).expect(409)).body.code).toBe('NOT_DISCOVERED');
    const saved = await defend(ana, ['XX', 'GHOST', 'ECL']).expect(200);
    expect(saved.body.defense).toEqual(['XX', 'GHOST', 'ECL']);
  });

  it('shows rivals who defends, but not in which order', async () => {
    await ready(bob, ['GHOST', 'XX', 'ECL']);
    const [rival] = (await state(ana)).rivals;
    expect(rival).toEqual({
      id: bob.user.id,
      displayName: 'Bob',
      beaten: false,
      defenders: ['ECL', 'XX', 'GHOST'].map((character) => ({ character, variant: 'NORMAL' })),
    });
  });

  it('resolves an attack, counts it once and tells the rival', async () => {
    await ready(ana, STRONG);
    await ready(bob, WEAK);
    const id = randomUUID();
    const first = await attack(ana, bob, STRONG, id).expect(200);
    expect(first.body.battle).toMatchObject({ id, won: true, attackerId: ana.user.id });
    expect(first.body.battle.defenders).toMatchObject(WEAK.map((character) => ({ character })));
    const again = await attack(ana, bob, STRONG, id).expect(200);
    expect(again.body.battle).toEqual(first.body.battle);
    expect(again.body.state).toMatchObject({
      attacksLeft: 2,
      ranking: [
        { displayName: 'Ana', points: 3, wins: 1, holds: 0 },
        { displayName: 'Bob', points: 0 },
      ],
      battles: [
        { id, won: true, attacker: { displayName: 'Ana' }, defender: { displayName: 'Bob' } },
      ],
    });
    const news = await request(t.server).get('/api/notifications').set(bob.auth).expect(200);
    expect(news.body.items).toEqual([
      expect.objectContaining({ kind: 'ASSAULT', actor: 'Ana', subject: 'LOST' }),
    ]);
  });

  it('rewards a defence that holds, and lets the attacker try again', async () => {
    await ready(ana, WEAK);
    await ready(bob, STRONG);
    expect((await attack(ana, bob, WEAK).expect(200)).body.battle.won).toBe(false);
    expect((await state(bob)).ranking[0]).toMatchObject({
      displayName: 'Bob',
      points: 1,
      holds: 1,
    });
    await attack(ana, bob, WEAK).expect(200);
    await attack(ana, bob, WEAK).expect(200);
    expect((await attack(ana, bob, WEAK).expect(409)).body.code).toBe('NO_ATTACKS_LEFT');
    t.clock.advance(DAY);
    const later = await t.login('ana@example.com', 'member-password-1');
    expect((await state(later)).attacksLeft).toBe(3);
  });

  it('allows beating a rival once a day', async () => {
    await ready(ana, STRONG);
    await ready(bob, WEAK);
    await attack(ana, bob, STRONG).expect(200);
    expect((await state(ana)).rivals[0].beaten).toBe(true);
    expect((await attack(ana, bob, STRONG).expect(409)).body.code).toBe('ALREADY_BEATEN');
  });

  it('keeps the limit when several attacks arrive at once', async () => {
    await ready(ana, WEAK);
    await ready(bob, STRONG);
    const results = await Promise.all(Array.from({ length: 5 }, () => attack(ana, bob, WEAK)));
    expect(results.map(({ status }) => status).sort()).toEqual([200, 200, 200, 409, 409]);
  });

  it('refuses attacks without a defence, and on who cannot be attacked', async () => {
    await ready(bob, WEAK);
    await discover(ana, STRONG);
    expect((await attack(ana, bob, STRONG).expect(409)).body.code).toBe('NO_DEFENSE');
    await attack(bob, ana, WEAK).expect(404);
    await attack(bob, bob, WEAK).expect(404);
    await defend(ana, STRONG).expect(200);
    expect((await attack(ana, bob, WEAK).expect(409)).body.code).toBe('NOT_DISCOVERED');
    await query('UPDATE "User" SET active = false WHERE id = $1', [bob.user.id]);
    await attack(ana, bob, STRONG).expect(404);
    expect((await state(ana)).rivals).toEqual([]);
  });

  it('shows a battle only to who fought it', async () => {
    await ready(ana, STRONG);
    await ready(bob, WEAK);
    const { battle } = (await attack(ana, bob, STRONG).expect(200)).body;
    expect((await get(bob, `/battles/${battle.id}`).expect(200)).body).toEqual(battle);
    const eve = await t.createMember('eve@example.com', 'Eve');
    await get(eve, `/battles/${battle.id}`).expect(404);
    expect((await state(eve)).battles).toEqual([]);
  });

  it('starts the ranking again every week and names the champion', async () => {
    await ready(ana, STRONG);
    await ready(bob, WEAK);
    await attack(ana, bob, STRONG).expect(200);
    expect((await state(ana)).champions).toEqual([]);
    await query(`UPDATE "AssaultBattle" SET "createdAt" = "createdAt" - interval '7 days'`);
    const next = await state(bob);
    expect(next.ranking).toEqual([]);
    expect(next.champions).toEqual([{ id: ana.user.id, displayName: 'Ana' }]);
  });

  it('never touches the game of Nexo Tycoon', async () => {
    await ready(ana, STRONG);
    await ready(bob, WEAK);
    const revisions = () =>
      query('SELECT "userId", revision, coins FROM "TycoonPlayer" ORDER BY 1');
    const before = await revisions();
    await attack(ana, bob, STRONG).expect(200);
    expect(await revisions()).toEqual(before);
  });

  it('is only for members', async () => {
    await request(t.server).get('/api/assault').expect(401);
    await request(t.server)
      .get('/api/assault')
      .set((await t.login()).auth)
      .expect(403);
  });
});
