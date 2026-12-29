import request from 'supertest';
import { createTestApp, query, type TestApp } from './test-app.js';

const HOUR = 3600;

describe('Nexo Tycoon', () => {
  let t: TestApp;
  let auth: { Authorization: string };
  let userId: string;
  beforeEach(async () => {
    t = await createTestApp();
    const member = await t.createMember('ana@example.com', 'Ana');
    auth = member.auth;
    userId = member.user.id;
  });
  afterEach(() => t.close());

  const state = async (as = auth) =>
    (await request(t.server).get('/api/tycoon').set(as).expect(200)).body;
  const act = (path: string, body: object, as = auth) => t.post(`/tycoon/${path}`, body).set(as);
  /** Acts on the current revision. */
  const play = async (path: string, body: object = {}) =>
    act(path, { revision: (await state()).revision, ...body });
  const setPlayer = (sql: string) =>
    query(`UPDATE "TycoonPlayer" SET ${sql} WHERE "userId" = $1`, [userId]);
  const addUnit = async (character: string, variant = 'NORMAL') => {
    await state();
    await query(
      `INSERT INTO "TycoonUnit" (id, "userId", character, variant)
       VALUES (gen_random_uuid(), $1, $2, $3)`,
      [userId, character, variant],
    );
  };

  it('starts with a free box that is sure to give a character', async () => {
    const start = await state();
    expect(start).toMatchObject({
      coins: 0,
      incomePerSecond: 0,
      guaranteed: true,
      slots: { used: 0, total: 10 },
      paidBoxPrice: 12_000,
      units: [],
      discovered: [],
    });
    expect(start.freeBoxAt <= start.now).toBe(true);
    t.dice.next(0, 0);
    const res = await play('boxes', { payment: 'free' });
    expect(res.status).toBe(200);
    expect(res.body.reward).toEqual({
      kind: 'character',
      key: 'ECL',
      variant: 'NORMAL',
      isNew: true,
      income: 2,
      unitId: res.body.state.units[0].id,
      sold: null,
      unlocked: null,
    });
    expect(res.body.state).toMatchObject({
      guaranteed: false,
      incomePerSecond: 2,
      discovered: ['ECL:NORMAL'],
    });
  });

  it('gives one free box every 12 hours', async () => {
    t.dice.next(0, 0, 0, 0);
    expect((await play('boxes', { payment: 'free' })).status).toBe(200);
    expect((await play('boxes', { payment: 'free' })).body.code).toBe('BOX_NOT_READY');
    t.clock.advance(12 * HOUR + 1);
    expect((await play('boxes', { payment: 'free' })).status).toBe(200);
  });

  it('accrues while away up to the storage limit, and collects once', async () => {
    await addUnit('ECL');
    t.clock.advance(20 * HOUR);
    expect((await state()).accrued).toBe(8 * HOUR * 2);
    const collected = await play('collect');
    expect(collected.body.collected).toBe(8 * HOUR * 2);
    expect(collected.body.state).toMatchObject({ coins: 57_600, accrued: 0 });
    t.clock.advance(10);
    expect((await state()).accrued).toBeGreaterThanOrEqual(20);
  });

  it('ignores a repeated tap', async () => {
    await state();
    await setPlayer('coins = 1000000, guaranteed = true');
    const { revision } = await state();
    const results = await Promise.all([
      act('boxes', { revision, payment: 'coins' }),
      act('boxes', { revision, payment: 'coins' }),
      act('boxes', { revision, payment: 'coins' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('STATE_CHANGED');
    const after = await state();
    expect(after.coins).toBe(988_000);
    expect(after.units).toHaveLength(1);
  });

  it('sells boxes for the same price whatever the income', async () => {
    await addUnit('GOYO', 'LUCKY');
    expect((await state()).paidBoxPrice).toBe(12_000);
    await setPlayer('coins = 12000');
    const box = await play('boxes', { payment: 'coins' });
    expect(box.status).toBe(200);
    expect(box.body.state.coins).toBe(0);
  });

  it('opens a paid box only with enough coins', async () => {
    await state();
    await setPlayer('coins = 11999');
    expect((await play('boxes', { payment: 'coins' })).body.code).toBe('NOT_ENOUGH_COINS');
    expect((await state()).coins).toBe(11_999);
  });

  it('opens nothing, and keeps the free box, without a free slot', async () => {
    for (let i = 0; i < 10; i++) await addUnit('XX');
    expect((await play('boxes', { payment: 'free' })).body.code).toBe('NO_FREE_SLOT');
    const { units, freeBoxAt, now } = await state();
    expect(units).toHaveLength(10);
    expect(freeBoxAt <= now).toBe(true);
  });

  it('sells one copy, keeps it in the collection and settles its income first', async () => {
    t.dice.next(0, 0.8);
    await play('boxes', { payment: 'free' });
    t.clock.advance(HOUR);
    const [unit] = (await state()).units;
    expect(unit).toMatchObject({ character: 'ECL', variant: 'GOLD', income: 4, saleValue: 3600 });
    const res = await play(`units/${unit.id}/sell`);
    expect(res.status).toBe(200);
    expect(res.body.state).toMatchObject({ coins: 3600, units: [], discovered: ['ECL:GOLD'] });
    expect(res.body.state.accrued).toBeGreaterThanOrEqual(4 * HOUR);
    expect((await play(`units/${unit.id}/sell`)).status).toBe(404);
  });

  it("does not touch another player's characters", async () => {
    await addUnit('GOYO', 'LUCKY');
    const [unit] = (await state()).units;
    const bob = await t.createMember('bob@example.com', 'Bob');
    const { revision } = await state(bob.auth);
    await act(`units/${unit.id}/sell`, { revision }, bob.auth).expect(404);
    expect((await state()).units).toHaveLength(1);
  });

  it('upgrades for a rising price until the maximum', async () => {
    await state();
    await setPlayer('coins = 1000000');
    const res = await play('upgrades/slots');
    expect(res.body.state).toMatchObject({ coins: 600_000, slots: { total: 11 } });
    const slots = (body: { upgrades: { key: string }[] }) =>
      body.upgrades.find(({ key }) => key === 'slots');
    expect(slots(res.body.state)).toEqual({
      key: 'slots',
      level: 1,
      price: 600_000,
      value: 11,
      nextValue: 12,
    });
    await play('upgrades/slots');
    expect((await play('upgrades/slots')).body.code).toBe('NOT_ENOUGH_COINS');
    await setPlayer('coins = 1000000000000000, "slotsLevel" = 40');
    expect((await play('upgrades/slots')).body.code).toBe('MAX_LEVEL');
    expect((await play('upgrades/nope')).status).toBe(400);
  });

  it('applies an income upgrade only to what comes after it', async () => {
    await addUnit('GOYO');
    await setPlayer('coins = 600000');
    t.clock.advance(100);
    const { accrued } = await state();
    const res = await play('upgrades/income');
    expect(res.body.state.incomePerSecond).toBe(126);
    expect(res.body.state.accrued - accrued).toBeLessThan(120 * 5);
  });

  it('stores items, and stacks the time of x2', async () => {
    await addUnit('GOYO');
    await setPlayer('guaranteed = false');
    t.dice.next(0.3);
    const box = await play('boxes', { payment: 'free' });
    expect(box.body.reward).toEqual({ kind: 'item', key: 'DOUBLE' });
    await setPlayer('"doubleItems" = 2, "hoursItems" = 1');
    await play('items/DOUBLE/use');
    const twice = (await play('items/DOUBLE/use')).body.state;
    const minutes = (Date.parse(twice.doubleUntil) - Date.parse(twice.now)) / 60_000;
    expect(minutes).toBeGreaterThan(29.5);
    expect(minutes).toBeLessThanOrEqual(30);
    const hours = await play('items/HOURS/use');
    expect(hours.body.state.coins).toBe(120 * 7200);
    expect(hours.body.state.bag).toEqual({ DOUBLE: 0, HOURS: 0 });
    expect((await play('items/HOURS/use')).body.code).toBe('NO_ITEM');
  });

  it('uses several items at once, but never more than there are', async () => {
    await addUnit('GOYO');
    await setPlayer('"doubleItems" = 5, "hoursItems" = 4');
    const { state: doubled } = (await play('items/DOUBLE/use', { count: 4 })).body;
    const minutes = (Date.parse(doubled.doubleUntil) - Date.parse(doubled.now)) / 60_000;
    expect(minutes).toBe(60);
    const hours = await play('items/HOURS/use', { count: 3 });
    expect(hours.body.earned).toBe(3 * 120 * 7200);
    expect(hours.body.state.bag).toEqual({ DOUBLE: 1, HOURS: 1 });
    const refused = await play('items/HOURS/use', { count: 2 });
    expect(refused.body.code).toBe('NO_ITEM');
    expect((await state()).bag).toEqual({ DOUBLE: 1, HOURS: 1 });
    for (const count of [0, -1, 1.5, '2', 1e9]) {
      expect((await play('items/HOURS/use', { count })).status).toBe(400);
    }
  });

  it('makes the next box a sure character after a lucky box', async () => {
    await state();
    await setPlayer('guaranteed = false, coins = 1000000');
    t.dice.next(0.6);
    const box = await play('boxes', { payment: 'free' });
    expect(box.body.reward).toEqual({ kind: 'item', key: 'LUCKY_BOX' });
    expect(box.body.state.guaranteed).toBe(true);
    expect(box.body.state.odds.drops).not.toContainEqual(expect.objectContaining({ kind: 'item' }));
    const next = await play('boxes', { payment: 'coins' });
    expect(next.body.reward.kind).toBe('character');
    expect(next.body.state.guaranteed).toBe(false);
  });

  describe('taps', () => {
    it('take a minute off the free box and pay twice the income of a second', async () => {
      await addUnit('GOYO');
      await setPlayer('"freeBoxAt" = "freeBoxAt" + interval \'12 hours\'');
      const before = await state();
      expect(before.tap).toEqual({ coins: 240, skipMs: 60_000, perSecond: 5 });
      const res = await play('taps', { taps: 5 });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ taps: 5, earned: 1200, state: { coins: 1200 } });
      const skipped = Date.parse(before.freeBoxAt) - Date.parse(res.body.state.freeBoxAt);
      expect(skipped).toBe(5 * 60_000);
    });

    it('pay double during x2', async () => {
      await addUnit('GOYO');
      await setPlayer('"doubleItems" = 1');
      await play('items/DOUBLE/use');
      expect((await play('taps', { taps: 1 })).body.earned).toBe(480);
    });

    it('can make the box ready, and never save time for the next one', async () => {
      t.dice.next(0, 0);
      await play('boxes', { payment: 'free' });
      await setPlayer('"freeBoxAt" = "freeBoxAt" - interval \'11 hours 50 minutes\'');
      const { state: after } = (await play('taps', { taps: 50 })).body;
      expect(after.freeBoxAt).toBe(after.now);
      t.dice.next(0, 0);
      const box = await play('boxes', { payment: 'free' });
      expect(box.status).toBe(200);
      const wait = Date.parse(box.body.state.freeBoxAt) - Date.parse(box.body.state.now);
      expect(wait).toBe(12 * HOUR * 1000);
    });

    it('leave a box that was already ready as it was', async () => {
      const { freeBoxAt } = await state();
      expect((await play('taps', { taps: 3 })).body.state.freeBoxAt).toBe(freeBoxAt);
    });

    it('are limited by the server to five per second', async () => {
      await addUnit('GOYO');
      expect((await play('taps', { taps: 50 })).body.taps).toBe(50);
      expect((await play('taps', { taps: 50 })).body.taps).toBeLessThan(25);
      t.clock.advance(3600);
      expect((await play('taps', { taps: 50 })).body.taps).toBe(50);
    });

    it('are counted once, and refused when they make no sense', async () => {
      const { revision } = await state();
      const twice = await Promise.all([1, 2].map(() => act('taps', { revision, taps: 5 })));
      expect(twice.map((r) => r.status).sort()).toEqual([200, 409]);
      for (const taps of [0, -5, 51, 1.5, '5']) {
        expect((await play('taps', { taps })).status).toBe(400);
      }
    });
  });

  describe('automatic sale', () => {
    /** ECL Normal, and then ECL Gold. */
    const NORMAL = [0, 0];
    const GOLD = [0, 0.8];
    const open = async (rolls: number[]) => {
      await setPlayer('guaranteed = true, coins = 12000');
      t.dice.next(...rolls);
      const res = await play('boxes', { payment: 'coins' });
      expect(res.status).toBe(200);
      return res.body;
    };
    beforeEach(() => state());

    it('is off at first, so repeated characters stay', async () => {
      expect((await state()).autoSell).toEqual({ mode: 'OFF', versions: [] });
      await open(NORMAL);
      expect((await open(NORMAL)).state.units).toHaveLength(2);
    });

    it('can keep only the first of each version', async () => {
      const set = await play('auto-sell', { mode: 'REPEATED', versions: [] });
      expect(set.body.state.autoSell.mode).toBe('REPEATED');
      expect((await open(NORMAL)).reward).toMatchObject({ isNew: true, sold: null });
      const again = await open(NORMAL);
      expect(again.reward).toEqual({
        kind: 'character',
        key: 'ECL',
        variant: 'NORMAL',
        isNew: false,
        income: 2,
        unitId: null,
        sold: 1800,
        unlocked: null,
      });
      expect(again.state).toMatchObject({ coins: 1800, slots: { used: 1 } });
      // Another version of the same character is a new one.
      expect((await open(GOLD)).state.units).toHaveLength(2);
    });

    it('can sell only the chosen versions', async () => {
      await open(NORMAL);
      await open(GOLD);
      const set = await play('auto-sell', { mode: 'CHOSEN', versions: ['ECL:NORMAL'] });
      expect(set.body.state.autoSell).toEqual({ mode: 'CHOSEN', versions: ['ECL:NORMAL'] });
      // What is already in the lair is not touched.
      expect(set.body.state.units).toHaveLength(2);
      expect((await open(NORMAL)).reward.sold).toBe(1800);
      expect((await open(GOLD)).reward.sold).toBeNull();
      // The choice is kept while another mode is used.
      const off = await play('auto-sell', { mode: 'OFF', versions: ['ECL:NORMAL'] });
      expect(off.body.state.autoSell.versions).toEqual(['ECL:NORMAL']);
      expect((await open(NORMAL)).reward.sold).toBeNull();
      const none = await play('auto-sell', { mode: 'CHOSEN', versions: [] });
      expect(none.body.state.autoSell.versions).toEqual([]);
    });

    it('refuses versions never obtained and bad input', async () => {
      await open(NORMAL);
      const mode = 'CHOSEN';
      const unknown = await play('auto-sell', { mode, versions: ['ECL:NORMAL', 'GOYO:LUCKY'] });
      expect(unknown.status).toBe(409);
      expect(unknown.body.code).toBe('NOT_DISCOVERED');
      expect((await state()).autoSell).toEqual({ mode: 'OFF', versions: [] });
      for (const bad of [
        { mode: 'ALL', versions: [] },
        { mode },
        { mode, versions: [1] },
        { mode, versions: ['ECL:NORMAL', 'ECL:NORMAL'] },
      ]) {
        expect((await play('auto-sell', bad)).status).toBe(400);
      }
    });
  });

  describe('ten boxes at once', () => {
    beforeEach(() => state());

    it('cost ten times as much and tell what each one gave', async () => {
      expect(await state()).toMatchObject({ boxBatch: 10, boxBatches: [10, 100] });
      await setPlayer('coins = 130000, guaranteed = false');
      // A lucky box, the character it makes sure, an x2 and then ECL.
      t.dice.next(0.6, 0, 0, 0.3);
      for (let i = 0; i < 7; i++) t.dice.next(0.62, 0);
      const { body, status } = await play('boxes/batch');
      expect(status).toBe(200);
      expect((body.rewards as { kind: string }[]).map(({ kind }) => kind)).toEqual([
        'item',
        'character',
        'item',
        ...Array(7).fill('character'),
      ]);
      expect(body.rewards[1]).toMatchObject({ key: 'ECL', isNew: true });
      expect(body.rewards[3]).toMatchObject({ key: 'ECL', isNew: false });
      expect(body.state).toMatchObject({
        coins: 10_000,
        slots: { used: 8 },
        bag: { DOUBLE: 1 },
        discovered: ['ECL:NORMAL'],
      });
      const ids = (body.state.units as { id: string }[]).map(({ id }) => id);
      expect(ids).toContain(body.rewards[9].unitId);
    });

    it('stop when there is no slot left, and charge only the opened ones', async () => {
      for (let i = 0; i < 8; i++) await addUnit('XX');
      await setPlayer('coins = 120000, guaranteed = false');
      for (let i = 0; i < 10; i++) t.dice.next(0.62, 0);
      const { body } = await play('boxes/batch');
      expect(body.rewards).toHaveLength(2);
      expect(body.state).toMatchObject({ coins: 96_000, slots: { used: 10 } });
      await setPlayer('coins = 120000');
      expect((await play('boxes/batch')).body.code).toBe('NO_FREE_SLOT');
    });

    it('sell the repeated ones on the way, which frees their slots', async () => {
      await play('auto-sell', { mode: 'REPEATED', versions: [] });
      for (let i = 0; i < 9; i++) await addUnit('XX');
      await setPlayer('coins = 120000, guaranteed = false');
      for (let i = 0; i < 10; i++) t.dice.next(0.62, 0);
      const { body } = await play('boxes/batch');
      // The first ECL takes the last slot.
      expect(body.rewards).toHaveLength(1);
      await setPlayer('coins = 120000');
      await query('DELETE FROM "TycoonUnit" WHERE character = $1', ['XX']);
      for (let i = 0; i < 10; i++) t.dice.next(0.62, 0);
      const next = await play('boxes/batch');
      expect(next.body.rewards).toHaveLength(10);
      expect(next.body.state).toMatchObject({ coins: 18_000, slots: { used: 1 } });
    });

    it('can be a hundred, with the same rules', async () => {
      await play('auto-sell', { mode: 'REPEATED', versions: [] });
      await setPlayer('coins = 1199999, guaranteed = false');
      expect((await play('boxes/batch', { count: 100 })).body.code).toBe('NOT_ENOUGH_COINS');
      await setPlayer('coins = 1200000');
      for (let i = 0; i < 100; i++) t.dice.next(0.62, 0);
      const { body } = await play('boxes/batch', { count: 100 });
      expect(body.rewards).toHaveLength(100);
      // 99 repeated ones were sold at once.
      expect(body.state).toMatchObject({ coins: 99 * 1800, slots: { used: 1 } });
      expect((await play('boxes/batch', { count: 50 })).status).toBe(400);
    });

    it('of a hundred give the coins back when the slots run out', async () => {
      await setPlayer('coins = 1200000, guaranteed = false');
      for (let i = 0; i < 100; i++) t.dice.next(0.62, 0);
      const { body } = await play('boxes/batch', { count: 100 });
      expect(body.rewards).toHaveLength(10);
      expect(body.state).toMatchObject({ coins: 90 * 12_000, slots: { used: 10 } });
    });

    it('need the coins for all ten', async () => {
      await setPlayer('coins = 119999');
      expect((await play('boxes/batch')).body.code).toBe('NOT_ENOUGH_COINS');
      expect((await state()).coins).toBe(119_999);
    });
  });

  describe('badges', () => {
    const CHARACTERS = ['ECL', 'XX', 'BRYESTER', 'GHOST', 'EMAFAKE', 'LEINIUS', 'PACMIN', 'GOYO'];
    const VARIANTS = ['NORMAL', 'GOLD', 'GEM', 'GALACTIC', 'INFINITE', 'LUCKY'];
    const INFINITE = [0, 0.995];
    const LUCKY = [0, 0.9995];
    const discover = (character: string, variants: string[]) =>
      query(
        `INSERT INTO "TycoonDiscovery" ("userId", character, variant)
         SELECT $1, $2, unnest($3::text[])`,
        [userId, character, variants],
      );
    const open = async (rolls: number[]) => {
      await setPlayer('guaranteed = true, coins = 12000');
      t.dice.next(...rolls);
      return (await play('boxes', { payment: 'coins' })).body;
    };
    const shown = async (as = auth) =>
      (await request(t.server).get('/api/tycoon/badges').set(as).expect(200)).body;
    beforeEach(() => state());

    it('come with five versions, and grow with the lucky one', async () => {
      expect((await state()).badges).toEqual({ shown: null, earned: [] });
      await discover('ECL', ['NORMAL', 'GOLD', 'GEM', 'GALACTIC']);
      const frame = await open(INFINITE);
      expect(frame.reward.unlocked).toBe('FRAME');
      const ecl = { key: 'ECL', level: 'FRAME' };
      expect(frame.state.badges).toEqual({ shown: 'ECL', earned: [ecl] });
      expect(await shown()).toEqual({ badges: [{ userId, ...ecl }], hall: [] });
      expect((await open(INFINITE)).reward.unlocked).toBeNull();
      const master = await open(LUCKY);
      expect(master.reward.unlocked).toBe('MASTER');
      expect(master.state.badges.earned).toEqual([{ key: 'ECL', level: 'MASTER' }]);
    });

    it('need the other five even with the lucky one', async () => {
      await discover('ECL', ['NORMAL', 'GOLD', 'GEM', 'LUCKY']);
      expect((await state()).badges.earned).toEqual([]);
    });

    it('show the best one unless the player chooses', async () => {
      await discover('ECL', VARIANTS);
      await discover('GHOST', VARIANTS.slice(0, 5));
      expect((await state()).badges.shown).toBe('ECL');
      const chosen = await play('badge', { badge: 'GHOST' });
      expect(chosen.body.state.badges.shown).toBe('GHOST');
      expect((await shown()).badges).toEqual([{ userId, key: 'GHOST', level: 'FRAME' }]);
      await play('badge', { badge: 'NONE' });
      expect((await shown()).badges).toEqual([]);
      const refused = await play('badge', { badge: 'GOYO' });
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('NOT_EARNED');
      expect((await play('badge', { badge: 'NOBODY' })).status).toBe(400);
    });

    it('make a legend of who completes everything, once, and tell the group', async () => {
      const bob = await t.createMember('bob@example.com', 'Bob');
      for (const character of CHARACTERS) {
        await discover(character, character === 'ECL' ? VARIANTS.slice(0, 5) : VARIANTS);
      }
      const { reward, state: after } = await open(LUCKY);
      expect(reward.unlocked).toBe('LEGEND');
      expect(after.badges.shown).toBe('LEGEND');
      expect(after.badges.earned).toHaveLength(9);
      expect((await open(LUCKY)).reward.unlocked).toBeNull();
      const { badges, hall } = await shown(bob.auth);
      expect(badges).toEqual([{ userId, key: 'LEGEND', level: 'LEGEND' }]);
      expect(hall).toEqual([
        { id: userId, displayName: 'Ana', completedAt: expect.any(String) as string },
      ]);
      const news = await request(t.server).get('/api/notifications').set(bob.auth).expect(200);
      expect(news.body.items).toHaveLength(1);
      expect(news.body.items[0]).toMatchObject({ kind: 'COLLECTION', actor: 'Ana' });
    });
  });

  it('rejects bad input, visitors and the admin account', async () => {
    await act('boxes', { revision: 0, payment: 'stolen' }).expect(400);
    await act('collect', {}).expect(400);
    await request(t.server).get('/api/tycoon').expect(401);
    const admin = await t.login();
    await request(t.server).get('/api/tycoon').set(admin.auth).expect(403);
  });
});
