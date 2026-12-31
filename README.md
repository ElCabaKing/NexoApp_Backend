# NexoApp backend

API of a private, invitation-only app for a group of friends. NestJS 12, Prisma 7,
PostgreSQL. All routes are under `/api` and speak JSON.

## Local setup

Requires Node 24 or newer and Docker.

```sh
npm ci
npm run db:up                  # Postgres on localhost:55432
docker exec nexoapp-test-db createdb -U nexoapp nexoapp_dev
```

`npm run env:init` creates `.env` from `env.example` with a random `JWT_SECRET`
and admin password. Fill in `DATABASE_URL` (the local one is in `env.example`)
and `ADMIN_EMAIL`. Then:

```sh
npm run build
npx prisma migrate deploy
npm start                      # http://localhost:3000/api/health
```

With `EMAIL_PROVIDER=log` no email is sent: the message and its invite link are
printed to the console. The database container keeps its data in memory, so it is
lost when the container is removed.

| Command                           | Purpose                                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| `npm test`                        | Unit tests                                                                                         |
| `npm run test:e2e`                | HTTP tests against Postgres. **Wipes** `TEST_DATABASE_URL` (default: `nexoapp_test` on port 55432) |
| `npm run lint` / `npm run format` | ESLint and Prettier                                                                                |
| `npm run typecheck`               | Type check, tests included (run `npm run build` or `npm run prisma:generate` first)                |
| `npm run start:dev`               | Build and start                                                                                    |

After changing `prisma/schema.prisma`, create a migration with
`npx prisma migrate dev`. The partial unique indexes in the first migration are
hand written; keep them.

## Environment variables

| Name                            | Required     | Notes                                                           |
| ------------------------------- | ------------ | --------------------------------------------------------------- |
| `DATABASE_URL`                  | yes          | PostgreSQL connection string                                    |
| `JWT_SECRET`                    | yes          | 32 characters or more                                           |
| `FRONTEND_URL`                  | yes          | Public origin of the web app, used in invite links              |
| `EMAIL_PROVIDER`                | yes          | `brevo`, or `log` outside production                            |
| `BREVO_API_KEY`, `EMAIL_FROM`   | with `brevo` | The sender must be verified in Brevo                            |
| `EMAIL_FROM_NAME`               | no           | Defaults to `APP_NAME`                                          |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | first start  | Creates the admin if none exists; never changes an existing one |
| `APP_NAME`                      | no           | Default `NexoApp`                                               |
| `NODE_ENV`                      | no           | `development` (default), `test`, `production`                   |
| `PORT`                          | no           | Default `3000`                                                  |
| `TRUST_PROXY_HOPS`              | no           | Default `0`, `1` in production                                  |

The process refuses to start when the configuration is invalid.

## Deploying to Render

1. Create a PostgreSQL database (for example Prisma Postgres) and copy its
   direct `postgres://` connection string, with TLS enabled.
2. Create a Blueprint from this repository; `render.yaml` defines the service.
3. Fill in the variables Render asks for (all the `sync: false` ones).
4. After the first start, sign in as the admin. `ADMIN_EMAIL` and
   `ADMIN_PASSWORD` can then be removed from the environment (both together).
5. Point the frontend's `/api/*` rewrite at this service.

Each start runs `prisma migrate deploy` before the server. Free services sleep
when idle, so the first request after a pause is slow. Render blocks SMTP ports
on free services, which is why email goes through Brevo's HTTP API.

## Terms

`src/invitations/terms.ts` holds the version people must accept to join; the text
lives in the web app (`src/features/terms`). When the text changes, change both
versions together. Each member stores the accepted version and the time.

## Proxies and rate limits

Login, refresh, invitation lookup and acceptance are rate limited per client
address (login also per address and email). Counters live in memory, which fits
a single instance and resets on restart.

The client address comes from `X-Forwarded-For`, trusting `TRUST_PROXY_HOPS`
entries from the right. Too high a value lets a client forge its address and
escape the limits; too low a value makes everyone share a proxy's address, so
one person can exhaust the limit for all. The default of 1 is the safe starting
point. The real number of hops behind Render, especially through a static site
rewrite, has **not been verified**: check the addresses seen after deploying and
adjust.

No CORS headers are sent: the web app must call the API on its own origin.

## Closing the site

The admin can close the whole app from the web, or with `PUT /api/admin/site`.
While closed, every route answers 503 with code `SITE_CLOSED` to everybody but the
admin account. `/health` and logout keep working, wrong credentials still get 401,
and the admin can always sign in to open it again. No data or session is lost. If
the admin account is unreachable, empty the `Site` table to open the app.

## Email templates

The admin edits them in the app, or through `/api/admin/email-templates`. They
are read from the database on every send, so a change applies to the next email
without a restart. The default is inserted when missing and refreshed at startup
until somebody edits it; an edited template is never overwritten.

The `invitation` template accepts `{{inviteUrl}}`, `{{appName}}`,
`{{inviterName}}`, `{{expiresAt}}` and `{{appUrl}}` (the public address of the web
app, for images and links). `{{inviteUrl}}` is mandatory in both the
HTML and the text body, and unknown placeholders are rejected. Values are HTML
escaped in the HTML body only. Preview renders an unsaved draft with sample
values; "test" sends the saved template to the admin's own address.

## API

`user` is `{ id, email, displayName, role }`; `role` is `ADMIN` or `MEMBER`.
Authenticated routes take `Authorization: Bearer <accessToken>` (15 minutes).

| Route                          | Body                                             | Response                                                                                             |
| ------------------------------ | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `GET /health`                  |                                                  | `{ status }`                                                                                         |
| `POST /auth/login`             | `{ email, password }`                            | `{ accessToken, user }` and the refresh cookie                                                       |
| `POST /auth/refresh`           |                                                  | `{ accessToken, user }` and a new cookie                                                             |
| `POST /auth/logout`            |                                                  | 204                                                                                                  |
| `GET /auth/me`                 |                                                  | `user`                                                                                               |
| `POST /auth/invitation-info`   | `{ token }`                                      | `{ email, expiresAt }`                                                                               |
| `POST /auth/accept-invitation` | `{ token, displayName, password, termsVersion }` | As login. Password: 10 to 128 characters. 409 `TERMS_OUTDATED` unless the version is the current one |
| `GET /members`                 |                                                  | `[{ id, displayName }]`: everyone who joined, without the admin                                      |

Admin only:

| Route                                      | Body                             | Response                                                                            |
| ------------------------------------------ | -------------------------------- | ----------------------------------------------------------------------------------- |
| `GET /admin/invitations`                   |                                  | `invitation[]`                                                                      |
| `POST /admin/invitations`                  | `{ email }`                      | `invitation` (201), 409 if registered or invited                                    |
| `POST /admin/invitations/:id/resend`       |                                  | `invitation`, with a new link. The previous one stops working unless the send fails |
| `DELETE /admin/invitations/:id`            |                                  | 204                                                                                 |
| `GET /admin/site`                          |                                  | `{ closed }`                                                                        |
| `PUT /admin/site`                          | `{ closed }`                     | `{ closed }`                                                                        |
| `GET /admin/email-templates`               |                                  | `template[]`                                                                        |
| `GET /admin/email-templates/:key`          |                                  | `template`                                                                          |
| `PUT /admin/email-templates/:key`          | `{ subject, html, text }`        | `template`                                                                          |
| `POST /admin/email-templates/:key/preview` | any of `subject`, `html`, `text` | `{ subject, html, text }`                                                           |
| `POST /admin/email-templates/:key/test`    |                                  | `{ to, delivery }`, `sent` or `failed`                                              |

- `invitation`: `{ id, email, status, createdAt, expiresAt, delivery: { status, lastSentAt, error } }`,
  with `status` `pending`, `accepted`, `revoked` or `expired` and
  `delivery.status` `pending`, `sent` or `failed`. A failed send still returns 201.
- `template`: `{ key, subject, html, text, updatedAt, placeholders, requiredPlaceholders }`.

### Nexo Tycoon

An idle game with boxes of random rewards. Odds, prices and income live in
`src/tycoon/catalog.ts`. The server decides every roll, timer and balance; the
coins are fictional. Members only: the admin account gets 403.

| Route                         | Body                           | Response besides `state`                                                                                                          |
| ----------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `GET /tycoon`                 |                                | the state itself                                                                                                                  |
| `GET /tycoon/leaderboard`     |                                | players by income: `[{ id, displayName, incomePerSecond, discovered, best }]`, without coins                                      |
| `GET /tycoon/badges`          |                                | `badges`: what each member shows, `[{ userId, key, level }]`; `hall`: who has every version, `[{ id, displayName, completedAt }]` |
| `POST /tycoon/badge`          | `{ revision, badge }`          |                                                                                                                                   |
| `POST /tycoon/collect`        | `{ revision }`                 | `collected`                                                                                                                       |
| `POST /tycoon/taps`           | `{ revision, taps }`           | `taps` counted, `earned`                                                                                                          |
| `POST /tycoon/boxes`          | `{ revision, payment }`        | `reward`                                                                                                                          |
| `POST /tycoon/boxes/batch`    | `{ revision, count? }`         | `rewards`: 10 (default) or 100 paid boxes, fewer if the slots run out                                                             |
| `POST /tycoon/units/:id/sell` | `{ revision }`                 | `earned`                                                                                                                          |
| `POST /tycoon/auto-sell`      | `{ revision, mode, versions }` |                                                                                                                                   |
| `POST /tycoon/upgrades/:key`  | `{ revision }`                 |                                                                                                                                   |
| `POST /tycoon/items/:key/use` | `{ revision, count? }`         | `earned`, only for `HOURS`; uses `count` items, 1 by default                                                                      |

Each tap takes a minute off the free box and pays 200 % of the income of a
second. They are sent in groups of up to 50, and only five per second count.

`mode` of the automatic sale is `OFF`, `REPEATED` (only the first copy of each
version is kept) or `CHOSEN` (those in `versions`, like `ECL:GOLD`, which must
have been obtained before). It applies to what comes out of boxes from then on:
the `reward` then has `sold`, the coins, and no `unitId`.

Badges are only cosmetic and come from the versions ever obtained: `FRAME` for
every version of a character but the lucky one, `MASTER` for all six, `LEGEND`
for the 48. The best one is shown until the player sends another `badge`, or
`NONE`. The `reward` that earns one has its level in `unlocked`.

`payment` is `free` or `coins`. Every action carries the `revision` of the state
it was decided on and answers with the new one, so a repeated tap or a second
device gets `409` with `code: "STATE_CHANGED"` instead of paying twice; the
client should load the state again. Other refusals are `409` too:
`BOX_NOT_READY`, `NOT_ENOUGH_COINS`, `NO_FREE_SLOT`, `MAX_LEVEL`, `NO_ITEM`,
`NOT_DISCOVERED`, `NOT_EARNED`.

### Asalto a la guarida

An asynchronous duel between members with the characters of Nexo Tycoon. Members only.

| Route                      | Body                    | Response                                                         |
| -------------------------- | ----------------------- | ---------------------------------------------------------------- |
| `GET /assault`             |                         | the state: roster, defence, rivals, ranking, champions, battles  |
| `PUT /assault/defense`     | `{ team }`              | the state                                                        |
| `POST /assault/battles`    | `{ id, rivalId, team }` | `{ battle, state }`                                              |
| `GET /assault/battles/:id` |                         | `battle`, with both teams and every turn, only for who fought it |

A `team` is three different characters in the order they fight. Any character ever
discovered can be used, in its best version, even if every copy was sold; coins and
slots are never touched. Rivals see who defends, not the order.

The rules are in `src/assault/fight.ts` and involve no chance. A test plays every team
against every other one and fails if a character wins too much or too little, so run
`npm test` after changing a number, and update the texts of the web app.

There are three attacks per day, and a rival can be beaten once a day; both are renewed
at midnight in Ecuador. Winning an attack gives 3 points and holding a defence 1. The
ranking is computed from the battles of the week, which starts on Monday; `champions`
are last week's best. The `id` of a battle comes from the client, so repeating a request
answers with the same battle. Refusals are `409`: `NO_DEFENSE`, `NO_ATTACKS_LEFT`,
`ALREADY_BEATEN`, `NOT_DISCOVERED`.

### La Torre Oscura

A roguelike climb with references to Middle-earth, played with the characters of Nexo
Tycoon. Members only.

| Route                         | Body                   | Response                                                                         |
| ----------------------------- | ---------------------- | -------------------------------------------------------------------------------- |
| `GET /tower`                  |                        | the state: week, roster, run in progress, bosses beaten, upgrades, ranking       |
| `POST /tower/runs`            | `{ team }`             | `{ id, setup }`. Gives up the run in progress                                    |
| `POST /tower/runs/:id/finish` | `{ rules, decisions }` | `{ result: { won, floor, score }, state }`. An unfinished run counts as given up |
| `POST /tower/boons`           | `{ week, boon }`       | the state                                                                        |

`src/tower/engine` holds the rules: pure, seeded and without chance outside the seed.
The web app plays a run with a copy of it and sends only the decisions; the server plays
them again and computes the result, so a made-up score is impossible. Decisions that do
not fit answer 400. A player could still look ahead with the seed: accepted among friends.

After changing anything in that folder, raise `RULES`, run `npm run tower:sync` in the web
app and publish both. Runs started with other rules are dropped, and an outdated client
gets 409 `OUTDATED_RULES`.

A season is four weeks from Monday in Ecuador, the first one from 2026-12-28, each with
its boss: the Balrog, the Witch-king, Sauron, and Morgoth with Ungoliant. Beating one
offers three upgrades, of which one is kept for the rest of the season; the one of the
fourth week is for the next season. The ranking takes the best run of the week. Other
refusals are `409`: `NOT_DISCOVERED`, `NOT_OFFERED`.

### Plans, expenses and notifications

Members only: the admin account gets 403. Every change to plans or expenses
answers with the same view as its `GET`. The `id` of anything created comes from
the client, a UUID, so repeating a request whose answer was lost does nothing.

| Route                        | Body                                         | Notes                                                 |
| ---------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| `GET /plans`                 |                                              | `{ events, polls }`                                   |
| `POST /events`               | `{ id, title, place, startsAt }`             | The creator is going. 400 if it is in the past        |
| `PUT /events/:id/attendance` | `{ going }`                                  |                                                       |
| `DELETE /events/:id`         |                                              | Creator only                                          |
| `POST /polls`                | `{ id, question, options }`                  | 2 to 6 options                                        |
| `PUT /polls/:id/vote`        | `{ optionId }`                               | Replaces the previous vote. 409 `POLL_CLOSED`         |
| `POST /polls/:id/close`      |                                              | Creator only                                          |
| `GET /expenses`              |                                              | `{ balance, debts, expenses, settlements }`, in cents |
| `POST /expenses`             | `{ id, title, cents, paidById, sharedWith }` | Split equally                                         |
| `DELETE /expenses/:id`       |                                              | Creator only                                          |
| `POST /settlements`          | `{ id, fromId, toId, cents }`                | One of the current `debts`, or 409 `DEBT_CHANGED`     |
| `DELETE /settlements/:id`    |                                              | Creator only                                          |
| `GET /stats`                 |                                              | `{ spentCents, events, votes, people }`               |
| `GET /notifications`         |                                              | `{ unread, items }`, the last 30                      |
| `POST /notifications/read`   | `{ upTo }`                                   | Marks as read what was created until then             |

Past events are listed until 12 hours after they start, and closed polls for 14
days; both still count in the stats.

### Refresh behaviour

The refresh token is an `httpOnly`, `SameSite=Strict` cookie (`Secure` in
production) scoped to `/api/auth`, valid 30 days and replaced on every use.
Reusing a replaced token:

- Within 10 seconds, answers `409` with `code: "REFRESH_CONFLICT"` (two tabs
  refreshed at once). The client should retry, by which time the browser holds
  the new cookie.
- Later, if the token that replaced it was never used, issues another one: the
  first answer was probably lost on the way. The unused one stops working, and
  presenting it revokes the whole session.
- Otherwise revokes the whole session, as the token may be stolen.

So a thief replaying the last replaced cookie is noticed when the real browser
next refreshes, within minutes of use, rather than at once.
