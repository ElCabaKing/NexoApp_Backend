import request from 'supertest';
import { RULES } from '../src/tower/engine/content.js';
import { winningRun } from '../src/tower/engine/bot.js';
import { boonOffer, seasonWeek } from '../src/tower/engine/run.js';
import { createTestApp, MEMBER_PASSWORD, query, type TestApp } from './test-app.js';

type Person = Awaited<ReturnType<TestApp['createMember']>>;
const TEAM = ['BRYESTER', 'GHOST', 'PACMIN'];
const WEEK = 7 * 24 * 3600;
/** Wednesday of the first week of the second season. */
const START = Date.parse('2027-01-27T17:00:00Z');
const FIRST = 4;

describe('La Torre Oscura', () => {
  let t: TestApp;
  let ana: Person;
  beforeEach(async () => {
    t = await createTestApp();
    t.clock.offsetMs = START - Date.now();
    ana = await t.createMember('ana@example.com', 'Ana');
    await discover(ana);
  });
  afterEach(() => t.close());

  const discover = async (who: Person) => {
    await request(t.server).get('/api/tycoon').set(who.auth).expect(200);
    for (const character of TEAM) {
      await query(
        'INSERT INTO "TycoonDiscovery" ("userId", character, variant) VALUES ($1, $2, $3)',
        [who.user.id, character, 'GOLD'],
      );
    }
  };
  const state = async (who = ana) =>
    (await request(t.server).get('/api/tower').set(who.auth).expect(200)).body;
  const start = (team: unknown = TEAM, who = ana) => t.post('/tower/runs', { team }).set(who.auth);
  const finish = (id: string, body: object, who = ana) =>
    t.post(`/tower/runs/${id}/finish`, { rules: RULES, ...body }).set(who.auth);
  const choose = (week: number, boon: string, who = ana) =>
    t.post('/tower/boons', { week, boon }).set(who.auth);
  /** Starts a run and replaces its setup by one known to beat the boss. */
  const win = async (week: number, who = ana) => {
    const { setup, decisions } = winningRun(week);
    const { id } = (await start(TEAM, who).expect(200)).body;
    await query('UPDATE "TowerRun" SET setup = $1 WHERE id = $2', [JSON.stringify(setup), id]);
    return {
      id: id as string,
      decisions,
      answer: await finish(id, { decisions }, who).expect(200),
    };
  };

  it('starts empty, and keeps the run in progress', async () => {
    expect(await state()).toMatchObject({
      rules: RULES,
      week: FIRST,
      endsAt: '2027-02-01T05:00:00.000Z',
      roster: [
        { character: 'BRYESTER', variant: 'GOLD' },
        { character: 'GHOST', variant: 'GOLD' },
        { character: 'PACMIN', variant: 'GOLD' },
      ],
      run: null,
      beaten: [],
      boons: [],
      offer: null,
      ranking: [],
    });
    const first = (await start().expect(200)).body;
    expect(first.setup).toMatchObject({ week: FIRST, boons: [] });
    expect((await state()).run).toEqual(first);
    const second = (await start(['PACMIN', 'GHOST', 'BRYESTER']).expect(200)).body;
    expect((await state()).run).toEqual(second);
    await finish(first.id, { decisions: [] }).expect(404);
  });

  it('takes only three characters already obtained', async () => {
    await start(['GHOST', 'PACMIN']).expect(400);
    await start(['GHOST', 'GHOST', 'PACMIN']).expect(400);
    expect((await start(['GHOST', 'PACMIN', 'GOYO']).expect(409)).body.code).toBe('NOT_DISCOVERED');
  });

  it('computes the result itself, and refuses impossible runs', async () => {
    const { id } = (await start().expect(200)).body;
    await finish(id, { decisions: ['path:0', 'take:0'] }).expect(400);
    await finish(id, { decisions: ['DROP TABLE'] }).expect(400);
    await finish(id, { decisions: 'path:0' }).expect(400);
    expect((await finish(id, { decisions: [], rules: RULES + 1 }).expect(409)).body.code).toBe(
      'OUTDATED_RULES',
    );
    // Given up at once.
    const { body } = await finish(id, { decisions: ['path:0'] }).expect(200);
    expect(body.result).toEqual({ won: false, floor: 0, score: 0 });
    expect(body.state.run).toBeNull();
  });

  it("does not finish somebody else's run", async () => {
    const bob = await t.createMember('bob@example.com', 'Bob');
    const { id } = (await start().expect(200)).body;
    await finish(id, { decisions: [] }, bob).expect(404);
    expect((await state()).run.id).toBe(id);
  });

  it('counts a victory once, tells the others once and ranks the best run', async () => {
    const bob = await t.createMember('bob@example.com', 'Bob');
    const { id, decisions, answer } = await win(FIRST);
    expect(answer.body.result).toMatchObject({ won: true, floor: 10 });
    const again = await finish(id, { decisions }).expect(200);
    expect(again.body).toEqual(answer.body);
    await win(FIRST);
    const other = (await start().expect(200)).body;
    await finish(other.id, { decisions: [] }).expect(200);
    const { ranking, beaten } = await state(bob);
    expect(ranking).toEqual([
      {
        id: ana.user.id,
        displayName: 'Ana',
        won: true,
        floor: 10,
        score: answer.body.result.score,
      },
    ]);
    expect(beaten).toEqual([]);
    const news = await request(t.server).get('/api/notifications').set(bob.auth).expect(200);
    expect(news.body.items).toEqual([
      expect.objectContaining({ kind: 'TOWER', actor: 'Ana', subject: '1' }),
    ]);
  });

  it('offers one upgrade for the season after beating the boss', async () => {
    await choose(FIRST, 'EAGLES').expect(409);
    const { answer } = await win(FIRST);
    const { offer, beaten } = answer.body.state;
    expect(beaten).toEqual([0]);
    expect(offer).toEqual({ week: FIRST, boss: 0, boons: boonOffer(FIRST, []) });
    const [boon, other] = offer.boons as string[];
    await choose(FIRST + 1, boon).expect(409);
    await choose(FIRST, 'NOPE').expect(400);
    const chosen = await choose(FIRST, boon).expect(200);
    expect(chosen.body).toMatchObject({ boons: [boon], offer: null });
    await choose(FIRST, boon).expect(200);
    expect((await choose(FIRST, other).expect(409)).body.code).toBe('NOT_OFFERED');
    expect((await start().expect(200)).body.setup.boons).toEqual([boon]);

    t.clock.advance(WEEK);
    ana = await t.login('ana@example.com', MEMBER_PASSWORD);
    expect(await state()).toMatchObject({ week: FIRST + 1, boons: [boon], ranking: [] });
  });

  it('keeps the upgrade of the last boss for the next season only', async () => {
    t.clock.advance(3 * WEEK);
    ana = await t.login('ana@example.com', MEMBER_PASSWORD);
    const last = FIRST + 3;
    expect(seasonWeek(last)).toBe(3);
    const { answer } = await win(last);
    const [boon] = answer.body.state.offer.boons as string[];
    expect((await choose(last, boon).expect(200)).body).toMatchObject({ boons: [], offer: null });
    t.clock.advance(WEEK);
    ana = await t.login('ana@example.com', MEMBER_PASSWORD);
    expect(await state()).toMatchObject({ week: last + 1, boons: [boon], beaten: [], offer: null });
    t.clock.advance(4 * WEEK);
    ana = await t.login('ana@example.com', MEMBER_PASSWORD);
    expect((await state()).boons).toEqual([]);
  });

  it('is only for members', async () => {
    await request(t.server).get('/api/tower').expect(401);
    await request(t.server)
      .get('/api/tower')
      .set((await t.login()).auth)
      .expect(403);
  });
});
