# CarDealer

A car auction marketplace for Ghana. Sellers list a car with photos and run a timed Auction; buyers bid live, and a Bid in the final two minutes extends the Auction so nobody wins by sniping. When an Auction closes, the Winner and the Seller settle the Sale off-platform, then rate each other. Sellers can upgrade to a paid Plan (Paystack) for more open Auctions and Featured placement, and Claude helps along the way: it suggests listing details from the photos, prices a car from comparable sales, turns a plain-language search into filters and answers buyers' questions from the listing.

![Live bidding: the Current Bid, Bid count and time left update as other people bid, and a late Bid extends the end time](docs/media/live-bidding.gif)

## Live demo

- **Web app:** _pending the production deploy (#12)_
- **API docs (Swagger UI):** _pending the production deploy (#12)_; locally at `http://localhost:<API_PORT>/api/v1/docs/`

Demo accounts (password `sample-password`), created by the demo seed (`pnpm db:seed`, see [Demo data](#demo-data)):

| Account | Email | What to try |
| --- | --- | --- |
| Seller | `seller@example.com` | On Premium, so their six Active Auctions are Featured on the home page. My Auctions, the dashboard, Sales (one waiting for the Winner), Ratings and Reputation, a Conversation with a buyer, the listing assistant and price guidance when listing. |
| Bidder | `bidder@example.com` | Leading on some Auctions and outbid on another (My Bids), a Watchlist, won Auctions, a Pending Sale to confirm, a Completed one with Ratings and one that Fell Through. |
| Admin | `admin@example.com` | The Reports queue (one open Report), Auctions and user search, suspension, the audit log. |

The demo data is reset by re-running the seed, which lays the Auctions out again around the current time (the soonest ends about 40 minutes later).

## Screenshots

The listing assistant: Suggestions from the Seller's photos, each with its confidence, accepted field by field (here with the AI faked, as in the end-to-end tests).

<img src="docs/media/listing-assistant.png" alt="The Sell your car wizard's photo step with the listing assistant's Suggestions: make and model added, a year range to choose from, body type, colour and a description to accept, and a condition note it could not judge" width="560">

Both images are captured by `pnpm --filter @cardealer/web media` against the demo data (see [Demo data](#demo-data)); the car photos are illustrations drawn for the demo, not real cars.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    Web["React web app<br/>(Vite, TanStack Query,<br/>typed openapi-fetch client)"]
  end
  subgraph API["API (Express 5 on Node 26)"]
    Routes["Routes<br/>(zod contracts → OpenAPI)"]
    Modules["Feature modules<br/>auctions, bids, sales, plans,<br/>moderation, AI, ..."]
    Jobs["Job worker<br/>(pg-boss)"]
    RT["Socket.IO<br/>(Auction and Conversation rooms)"]
    Routes --> Modules
    Modules --> RT
    Jobs --> Modules
  end
  DB[("Postgres<br/>(Prisma; pg-boss queue)")]
  R2[("Cloudflare R2<br/>photos")]
  Claude["Claude<br/>(AI features)"]
  Paystack["Paystack<br/>(Plan purchases)"]
  Resend["Resend<br/>(email)"]
  Sentry["Sentry"]

  Web -- "REST /api/v1" --> Routes
  Web <-- "live events" --> RT
  Web -- "presigned PUT" --> R2
  Modules --> DB
  Jobs --> DB
  Modules --> R2
  Modules --> Claude
  Modules --> Paystack
  Paystack -- "webhook" --> Routes
  Modules --> Resend
  API -.-> Sentry
  Web -.-> Sentry
```

- **One contract, both ends.** Every request and response is a zod schema in `packages/contracts`; the API parses with it, the OpenAPI document is generated from it, and the web client's types are generated from that document.
- **Ports and adapters.** The API reaches the outside world only through ports (`apps/api/src/ports/`): storage, email, payments, AI, jobs, clock, error reporting. The composition root (`src/container.ts`) picks the production adapters; tests swap in fakes, so every test runs the real app over HTTP against real Postgres.
- **Bids** are one atomic conditional update on the Auction row (ADR-0004), and the server closes Auctions with jobs plus a recovery sweep (ADR-0005). Every change is announced after commit to Socket.IO rooms (ADR-0003).
- **The platform never touches the car payment** (ADR-0006): a Sale is the Winner and Seller confirming the outcome; only Plans are paid through Paystack.

### Architecture decisions

| ADR | Decision |
| --- | --- |
| [0001](docs/adr/0001-monorepo-with-rebuilt-frontend.md) | Monorepo with a rebuilt frontend and a contract-first API |
| [0002](docs/adr/0002-express-and-prisma-replace-spring-boot.md) | Express and Prisma replace Spring Boot |
| [0003](docs/adr/0003-socketio-replaces-stomp.md) | Socket.IO replaces STOMP over SockJS |
| [0004](docs/adr/0004-bids-via-atomic-conditional-update.md) | Bids are placed with an atomic conditional update, not row locks |
| [0005](docs/adr/0005-server-driven-auction-closing-with-pg-boss.md) | The server closes Auctions, scheduled with pg-boss |
| [0006](docs/adr/0006-platform-never-handles-the-car-payment.md) | The platform never handles the car payment |
| [0007](docs/adr/0007-moderation-never-rewinds-an-auction.md) | Moderation never rewinds an Auction |
| [0008](docs/adr/0008-account-deletion-anonymises.md) | Account deletion anonymises the user instead of erasing them |
| [0009](docs/adr/0009-proving-the-email-settles-who-owns-an-account.md) | Proving the email settles who owns an account |
| [0010](docs/adr/0010-deleting-an-auction-never-erases-other-users-records.md) | Deleting an Auction never erases other users' records |

The domain language (Auction, Current Bid, Extension, Sale, Featured, ...) is defined in [GLOSSARY.md](GLOSSARY.md).

## AI evaluation

Each AI feature has an evaluation suite (`apps/api/evals`, details in [its README](apps/api/evals/README.md)) that calls Claude with a fixed, versioned set of cases and fails CI when a gated metric drops below its threshold:

| Suite | Set (v1) | Gated on, for example |
| --- | --- | --- |
| Natural-language search | 30 queries | exact filters, field F1, sort, recognising what it can't map |
| Price guidance | 13 Vehicles with synthetic comparables | expected price within the agreed range, reasoning grounded in the comparables |
| Ask about this car | 23 questions on 3 Auctions | right outcome, declining what the listing doesn't say, citing fields, no invented answers |
| Listing assistant | 5 synthetic no-vehicle images | saying when no vehicle is visible (attribute accuracy waits for labelled photos) |

**Results: pending a live run.** The suites were built without an API key; the only runs so far are offline dry runs that check the harness, not a model, so there are no quality numbers to report yet. Once the `ANTHROPIC_API_KEY` secret is set, the `AI evals` workflow (or `pnpm evals --reps 3`) produces them, and they are recorded in [the evals README](apps/api/evals/README.md#results).

## Testing

- **API** (`pnpm test`): vitest + supertest through HTTP against real Postgres, with only the outside world faked (email outbox, clock, storage, AI, Paystack, job queue). Then the eval harness's own tests.
- **End to end** (`pnpm e2e`): Playwright against a real API and web server, with faked AI, Google and Paystack. The full journeys:

  | Journey | Spec (`apps/web/e2e/`) |
  | --- | --- |
  | Sell: the four-step wizard with photos, then a live Bid and Buy Now | `marketplace.spec.ts`, `sell-wizard.spec.ts` |
  | Bidding war with an Extension, close at the end time, Sale, Ratings | `full-journey.spec.ts` |
  | Sale confirmed or Fell Through | `sales.spec.ts`, `ratings.spec.ts` |
  | Upgrade a Plan through checkout | `billing.spec.ts` |
  | Listing assistant (AI faked) | `listing-assistant.spec.ts`, also `price-guidance.spec.ts`, `natural-language-search.spec.ts`, `ask-about-car.spec.ts` |
  | Report an Auction, an Admin removes it | `moderation.spec.ts` |

  Plus accessibility (axe) and keyboard-only journeys, and Lighthouse budgets in CI (see [CI](#ci)).
- **AI evaluations** (`pnpm evals`): see [AI evaluation](#ai-evaluation).

## Remaining manual steps

These need the repository owner and are not automated here:

- **Deploy (#12)**, then fill in the live demo and API docs links above and run `pnpm db:seed --force` against production (see [Demo data](#demo-data)).
- **Archive the old repositories** `bidding-app-frontend`, `springboot-bidding-app-api` and `bidding-app-api`, each with a README pointer to this repo (the old Spring Boot repo's committed secrets must be rotated, never reused).
- Set the `ANTHROPIC_API_KEY` secret and record the first live evaluation results.
- One manual Plan purchase in Paystack test mode.

## Stack

pnpm + Turborepo monorepo:

| Workspace | What |
| --- | --- |
| `apps/api` | Express 5, Prisma 7 (Postgres), pino, helmet. TypeScript run natively by Node 26. |
| `apps/web` | React 19, Vite, TanStack Query, React Router, Tailwind 4 + shadcn/ui. |
| `packages/contracts` | zod schemas for every request and response; they generate the OpenAPI 3.1 document. |
| `packages/tsconfig`, `packages/eslint-config` | Shared strict TypeScript and lint presets. |

The web app calls the API through a typed client (`openapi-fetch`) whose types are generated from the OpenAPI document. Interactive API docs are served at `/api/v1/docs/`, the document at `/api/v1/openapi.json`.

## Development

Requirements: Node 26, pnpm 10, Docker.

```sh
cp .env.example .env   # ports, database URLs, CORS origins
pnpm install
pnpm db:up && pnpm --filter @cardealer/api db:prepare   # start Postgres, create and migrate the database
pnpm db:seed           # demo marketplace and sample users (optional)
pnpm dev               # starts Postgres (Docker Compose), the API and the web app with hot reload
pnpm lint && pnpm typecheck && pnpm test               # checks and API tests
pnpm --filter @cardealer/web exec playwright install chromium && pnpm e2e   # end-to-end journeys
```

The web app runs on `WEB_PORT` and forwards `/api` to the API on `API_PORT`. Without an `ANTHROPIC_API_KEY` the AI features are hidden; everything else works with no outside accounts (email is logged, photos are kept in memory, Plan purchases go through a fake Paystack page).

### Postgres

`docker-compose.yml` defines a single Postgres container (`cardealer-postgres`, host port **54329**) with a fixed project name, so every checkout and git worktree on a machine shares it. `pnpm db:up` starts it and is a no-op when it is already running. Each checkout uses its own databases inside it, named in its `.env`; databases are created on demand.

### Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Postgres, then API + web with hot reload. The API applies pending migrations before starting. |
| `pnpm db:up` | Start the shared Postgres (no-op if running). |
| `pnpm lint` / `pnpm typecheck` | Lint and type-check every workspace. |
| `pnpm test` | API tests: vitest + supertest against real Postgres, then the AI eval harness's own tests. |
| `pnpm evals` | AI evaluation suites against Claude (needs `ANTHROPIC_API_KEY`); `--dry-run oracle` checks the harness offline. See [`apps/api/evals/README.md`](apps/api/evals/README.md). |
| `pnpm e2e` | Playwright journeys. Starts its own API and web servers (`API_PORT+2`, `WEB_PORT+2`, database `<DATABASE_URL name>_e2e`). Run `pnpm --filter @cardealer/web exec playwright install chromium` once. |
| `pnpm generate` | Regenerate `packages/contracts/openapi.json` and the web client types. |
| `pnpm generate:check` | Fail if the generated files are out of date (CI runs this). |
| `pnpm build` | Production build of the web app. |
| `pnpm --filter @cardealer/api db:migrate --name <change>` | Create and apply a migration after editing `apps/api/prisma/schema.prisma`. |
| `pnpm db:seed` | Create (or restore) the sample users and the demo marketplace (see [Demo data](#demo-data)). Refuses to run with `NODE_ENV=production` unless given `--force`. |
| `pnpm --filter @cardealer/web media` | Re-capture the README's screenshot and GIF (`docs/media/`) against a freshly seeded database; needs `ffmpeg`. `media:photos` re-renders the demo car illustrations. |
| `pnpm admin:create --email <email>` | Make an existing user an Admin, or create one (see below). |

### Admins and sample users

No API route can set or change a role: admin rights come only from the admin command, which talks to the database in `DATABASE_URL`. It is idempotent.

```sh
pnpm admin:create --email ama@example.com                                   # promote an existing user
pnpm admin:create --email ops@example.com --first-name Ops --last-name Team  # create a verified Admin; prompts for the password
echo "$ADMIN_PASSWORD" | pnpm admin:create --email ops@example.com --first-name Ops --last-name Team  # non-interactive
```

In a deployed environment without pnpm, run `node src/cli/create-admin.ts ...` from `apps/api`.

`pnpm db:seed` creates these users; re-running restores them (role, verification, password) and leaves every other user alone. Users with a password sign in with `sample-password`.

| Email | Kind |
| --- | --- |
| `verified@example.com` | Verified User |
| `unverified@example.com` | Has not verified their email |
| `google-only@example.com` | Verified, no password, linked to Google account `sample-google-only` (sign in with a fake Google token in tests and Playwright) |
| `admin@example.com` | Admin |

### Demo data

`pnpm db:seed` also builds the demo marketplace (`apps/api/src/cli/demo-marketplace.ts`), owned by the demo users: `seller@example.com` and `bidder@example.com` (the [demo accounts](#live-demo)) and six more Sellers and Bidders (also `@example.com`, same password). Around the current time it lays out:

- 10 Active Auctions ending at staggered times, from about 40 minutes to 6 days away, with Bid histories; the six of the demo Seller, who is on Premium, are Featured. One Scheduled Auction.
- 10 Closed Auctions, 9 with a Winner, including 7 Toyota Corollas (2016 to 2020) sold within the last year, so price guidance for a Corolla has enough comparables for medium confidence. Their Sales are Completed with Ratings on both sides, Pending, or Fell Through, each with the Winner's Conversation.
- A Watchlist, a pre-bid Conversation and an open Report for the Admin queue.

Every Vehicle has two photos: illustrations committed under `apps/api/demo/photos` (drawn by `apps/web/media/render-demo-photos.ts`, so the repo holds no photo it has no right to). With R2 configured, the seed uploads them to the bucket (once); with in-memory storage the API serves them straight from those files, so they survive restarts.

Re-running the seed deletes the demo users' Auctions, with everything hanging off them (including other people's Bids on them), and lays the marketplace out again; nobody else's data is touched. The demo users' email notifications are switched off (their addresses are placeholders). The seed writes rows directly: the API's minute sweep closes demo Auctions as they end and opens their Sales. Against production (after #12): `NODE_ENV=production pnpm db:seed --force` with the production `DATABASE_URL` and R2 settings, or `node src/cli/seed.ts --force` from `apps/api` on the server. Note that the demo Admin's password is published: change it (or skip the demo Admin) if the deployment is not purely a demo.

### Environment

All settings come from the environment, loaded from the untracked repo-root `.env` (see `.env.example`). The API validates its environment with zod at startup and refuses to start, naming each bad variable, if anything is missing or invalid.

| Variable | Used by |
| --- | --- |
| `API_PORT`, `WEB_PORT` | API listen port; Vite dev server port (and its `/api` proxy target). |
| `DATABASE_URL` | API and Prisma CLI. |
| `TEST_DATABASE_URL` | API tests. Migrated once per run as a template; each test worker gets its own copy (`<name>_w<n>`). |
| `CORS_ORIGINS` | Comma-separated browser origins allowed to call the API. |
| `WEB_APP_URL` | Web app origin for links in emails. Defaults to the first `CORS_ORIGINS` entry; required in production. |
| `TRUST_PROXY` | Number of reverse proxies whose `X-Forwarded-For` is trusted, so rate limits see the real client IP (default 0). |
| `RESEND_API_KEY`, `EMAIL_FROM` | Send email through Resend. Without a key, email is written to the log (tests record it instead). Required in production. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` | Photo storage in Cloudflare R2 (all or none; required in production). The bucket needs public read access at `R2_PUBLIC_URL` and a CORS rule allowing `PUT` with `Content-Type` from the web origin. Without them, photos are kept in memory and served by the API under `/api/v1/__storage__` (lost on restart). |
| `PAYSTACK_SECRET_KEY` | Paystack secret key for Plan purchases: starts and verifies transactions and checks webhook signatures (HMAC SHA-512). Required in production; set the Paystack webhook URL to `<API origin>/api/v1/billing/paystack/webhook`. Without it (and always on test-mode servers) a fake Paystack serves its own checkout page under `/api/v1/__fake-paystack__` (no money moves). `PAYSTACK_BASE_URL` only points it at a stand-in. |
| `DISABLE_RATE_LIMITS` | Turns rate limiting off; only the Playwright API server sets it. Refused in production. |
| `PASSWORD_HASH_ROUNDS` | bcrypt cost factor (default 12; tests use 4). |
| `JWT_SECRET` | Signs access tokens (at least 32 characters). Required in production; elsewhere a random one is made at startup. |
| `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS` | Session lifetimes (default 15 minutes and 30 days). |
| `REFRESH_COOKIE_SAME_SITE` | `strict` (default), `lax` or `none`. `strict` needs the web app and API on one site, e.g. the web host proxying `/api`. |
| `AUCTION_MIN_DURATION_MINUTES`, `AUCTION_MAX_DURATION_DAYS` | Shortest and longest Auction, start to end (default 60 minutes and 30 days). |
| `MINIMUM_INCREMENT_PESEWAS` | How much every Bid after the first must exceed the Current Bid (default 10000 = GHS 100). |
| `AUCTION_EXTENSION_WINDOW_MINUTES`, `AUCTION_EXTENSION_MINUTES` | A Bid this close to the end time pushes it back by this much (default 2 and 2). |
| `PLAN_STANDARD_PRICE_PESEWAS`, `PLAN_PREMIUM_PRICE_PESEWAS`, `PLAN_DURATION_DAYS` | Price of one Standard / Premium purchase in pesewas and the days it lasts (default 15000, 40000, 30). |
| `ANTHROPIC_API_KEY` | Claude for the AI features. Without it AI is unavailable and the web app hides every AI feature; tests and `NODE_ENV=test` servers use a scriptable fake instead. |
| `AI_FEATURE_LISTING_ASSISTANT`, `AI_FEATURE_NATURAL_LANGUAGE_SEARCH`, `AI_FEATURE_PRICE_GUIDANCE`, `AI_FEATURE_ASK_ABOUT_CAR` | Feature flags, `on` (default) or `off`. An off feature is hidden and its routes answer 503. |
| `AI_MONTHLY_BUDGET_USD` | Monthly AI spend that raises the budget alarm: an error log and an email to every Admin, once a month (default 50). |
| `AI_TIMEOUT_SECONDS` | Per-attempt timeout of an AI request; the SDK retries twice (default 120). |
| `SENTRY_DSN`, `SENTRY_RELEASE`, `SENTRY_ENVIRONMENT` | Error reporting for the API (see [Operations](#operations)). Unset DSN = off. Release defaults to `RENDER_GIT_COMMIT`, environment to `NODE_ENV`. |
| `LOG_LEVEL`, `NODE_ENV` | Logging; `NODE_ENV=test` also enables test-only routes, the recording email outbox and the fake AI client. |
| `E2E_API_PORT`, `E2E_WEB_PORT`, `E2E_DATABASE_URL` | Optional overrides for Playwright's servers. |
| `VITE_API_URL` | Web build only: absolute API origin when the web app is not served behind the `/api` proxy. |
| `VITE_SENTRY_DSN`, `VITE_SENTRY_RELEASE`, `VITE_SENTRY_ENVIRONMENT` | Web build only: error reporting for the web app. Unset DSN = off (and Sentry is not even bundled). Release defaults to `VERCEL_GIT_COMMIT_SHA` on Vercel. |

### API conventions

- Every route is under `/api/v1`. Every error is `{ message, code, details? }`: throw `AppError` for expected failures, parse input with the contract's zod schema (a `ZodError` becomes a 400 `VALIDATION_FAILED`). Unknown routes are 404 `NOT_FOUND`; anything unexpected is a logged, generic 500.
- Every response has `X-Request-Id` (an incoming well-formed id is kept). Every log line written while handling a request carries `requestId`; credentials are redacted.
- The app is assembled in `src/container.ts` (composition root) from ports in `src/ports/` and adapters in `src/adapters/`. Code never calls `new Date()` or sends email directly: it uses the `clock` and `email` dependencies.
- Emails are rendered by functions in `apps/api/src/emails/templates.ts` (shared layout, HTML-escaped) and sent through the `email` port.
- Authentication: protect a route with a guard from `authGuards(deps)` (`requireAuth`, `requireVerified`, `requireAdmin`; in `src/modules/auth/authenticate.ts`) and read the user with `currentUser(req)`. Tests get a signed-in user with `signIn(app, { verified, role })` from `test/support/sessions.ts`. The daily `sessions.prune` job deletes session families and refresh tokens 7 days after they became unusable (revoked or expired), keeping recently rotated tokens so reuse detection still works.
- Rate limits: `createRateLimiter(deps).hit(rule, subject)` throws a 429 `RATE_LIMITED` with `Retry-After`. Counters live in Postgres and follow the injected clock; the hourly `rate-limits.prune` job deletes buckets whose window has passed.
- Photos: the browser uploads straight to storage through presigned URLs (`POST /photo-uploads`), so the API never handles image bytes; the database keeps object keys. Storage is the `storage` port (`src/ports/object-storage.ts`): R2 in production, in memory in tests.
- Background jobs (ADR-0005): the `jobs` port (`src/ports/job-queue.ts`) is pg-boss in production, keeping its queue in the app's database (schema `pgboss`, created on start); the API process works the jobs. Declare a module's jobs as `JobDefinition`s (`name`, idempotent `handler`, optional `cron` / `runAtStartup`) returned by its `<module>Jobs(deps)`, list that in `src/jobs.ts`, and queue runs with `deps.jobs.send(name, data, { runAt })`. Tests use an in-memory queue on the test clock: `app.jobs.runDue()`, `runScheduled()`, `run(name, data)`.
- Real-time (ADR-0003): Socket.IO shares the API's HTTP server and port at `/api/v1/socket.io` (`src/server.ts`). Sockets authenticate with the access token (anonymous allowed) and `join` rooms named `<kind>:<id>`; each kind's join rule is listed in `src/realtime/rooms.ts`. Clients only receive. Emit only after commit: `realtimeTransaction(deps, async (tx, emit) => ...)`, or `afterCommit` for Auction events. Tests use a real `socket.io-client` (`test/support/realtime.ts`).
- Auction lifecycle: the server opens and closes Auctions with the `auction-start` / `auction-close` jobs, plus a recovery sweep at startup and every minute. Every close (end time, Buy Now, Seller) goes through `afterCommit` with an `AUCTION_CLOSED` event, which also queues the `auction-closed` job for after-close work.
- Sales (ADR-0006): the `auction-closed` job opens one Sale per Auction with a Winner (a `sales-sweep` every 5 minutes and at startup covers a lost job), queues `sale-reminder` jobs at 7 and 14 days, and every Sale change is announced after commit on `deps.saleEvents` (subscribers in `src/modules/sales/sale-subscribers.ts`).
- Post-commit hooks: a module announces a committed change as an event on its `EventBus` (`src/events/event-bus.ts`): `deps.auctionEvents`, `saleEvents`, `conversationEvents`, `ratingEvents`. Other modules react without the publisher knowing them: add a subscriber to the hook's list in `src/modules/<module>/<module>-subscribers.ts`. Subscribers run in order and should be idempotent; one failing is logged and stops nothing.
- Tests call the real app over HTTP (`createTestApp()`); only the outside world is replaced (recording email outbox, controllable clock, in-memory photo storage, in-memory job queue). No unit tests of internal modules. A fault no request can cause (a hook subscriber that throws, a lost or redelivered event) is set up with a named helper in `test/support/event-faults.ts`.

## CI

GitHub Actions on every push and pull request: lint, typecheck, generated-files freshness and web build; API tests against a Postgres service; Playwright (including axe accessibility checks and keyboard-only journeys of the main flows); Lighthouse budgets. When a prompt or AI code changes, the AI evals workflow runs the evaluation suites and fails below their thresholds (skipped, with a notice, when the `ANTHROPIC_API_KEY` secret isn't set).

- **Lighthouse** (`pnpm --filter @cardealer/web lighthouse`, config `apps/web/lighthouserc.json`): builds the web app and runs Lighthouse three times on the home, browse, log-in and sign-up pages, served statically. The median run must score at least 0.85 for performance and 0.95 for accessibility, with LCP under 3 s, TBT under 300 ms, CLS under 0.1 and at most 450 kB of script. Reports are uploaded as the `lighthouse-report` artifact. Locally, point `CHROME_PATH` at a Chrome (e.g. Playwright's Chromium) if none is installed.
- **Accessibility**: `apps/web/e2e/accessibility.spec.ts` runs axe (WCAG 2.1 A/AA) on the main pages, signed out and in, and on the Buy Now dialog, a Sale and a Conversation; `keyboard.spec.ts` walks the main flows with the keyboard alone and checks every focused control shows a focus indicator.

## Operations

Turned on by the deploy (#12); everything below is off until its settings exist.

- **Error reporting (Sentry).** Create two Sentry projects (Node for the API, React for the web app).
  - API: set `SENTRY_DSN` on Render. Events carry the release (`SENTRY_RELEASE`, else Render's `RENDER_GIT_COMMIT`), the environment and a `request_id` tag equal to the response's `X-Request-Id`, so an event, the API's log lines (`requestId`) and a user's report can be matched. Everything logged at error level with an `err` is reported (unexpected 500s, failed jobs, failed event subscribers), through the `ErrorReporter` port (`apps/api/src/ports/error-reporter.ts`). No cookies, headers, bodies or user data are sent.
  - Web: set `VITE_SENTRY_DSN` (and optionally `VITE_SENTRY_ENVIRONMENT`, e.g. `preview` for preview deploys) in Vercel's build environment. Sentry is loaded on demand only when configured. Failed queries and mutations (5xx and network errors, not 4xx answers) and pages that crash while rendering are reported; API failures carry the failed response's `X-Request-Id` as `request_id`.
- **Uptime check.** `.github/workflows/uptime.yml` calls the readiness endpoint every 10 minutes (three attempts, 20 s apart) and fails when it doesn't answer 200; GitHub emails about failed scheduled runs. Set the repository variable `READINESS_URL` to `<API origin>/api/v1/health/ready`. Until then each run is skipped with a notice. It can also be run by hand (Actions > Uptime > Run workflow).
- **Account deletion** (ADR-0008): `DELETE /api/v1/me` anonymises the account to "Deleted user" and ends its sessions. It is refused while the user sells an open Auction, holds a Current Bid or is party to a Pending Sale; a checkout left open is marked failed (if Paystack still charges it, refund it from the Paystack dashboard).
