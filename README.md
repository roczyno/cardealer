# CarDealer

A car auction marketplace: timed auctions with live bidding, anti-sniping extensions, seller plans, and AI-assisted listings and search.

Work in progress. Start with:

- [GLOSSARY.md](GLOSSARY.md): the domain language
- [docs/adr/](docs/adr/): architectural decisions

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
pnpm dev               # starts Postgres (Docker Compose), the API and the web app with hot reload
```

The web app runs on `WEB_PORT` and forwards `/api` to the API on `API_PORT`.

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
| `pnpm db:seed` | Create (or restore) the sample users. Refuses to run with `NODE_ENV=production` unless given `--force`. |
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
- Authentication: protect a route with a guard from `authGuards(deps)` (`requireAuth`, `requireVerified`, `requireAdmin`; in `src/modules/auth/authenticate.ts`) and read the user with `currentUser(req)`. Tests get a signed-in user with `signIn(app, { verified, role })` from `test/support/sessions.ts`.
- Rate limits: `createRateLimiter(deps).hit(rule, subject)` throws a 429 `RATE_LIMITED` with `Retry-After`. Counters live in Postgres and follow the injected clock.
- Photos: the browser uploads straight to storage through presigned URLs (`POST /photo-uploads`), so the API never handles image bytes; the database keeps object keys. Storage is the `storage` port (`src/ports/object-storage.ts`): R2 in production, in memory in tests.
- Background jobs (ADR-0005): the `jobs` port (`src/ports/job-queue.ts`) is pg-boss in production, keeping its queue in the app's database (schema `pgboss`, created on start); the API process works the jobs. Declare a job as a `JobDefinition` (`name`, idempotent `handler`, optional `cron` / `runAtStartup`), list it in `src/jobs.ts`, and queue runs with `deps.jobs.send(name, data, { runAt })`. Tests use an in-memory queue on the test clock: `app.jobs.runDue()`, `runScheduled()`, `run(name, data)`.
- Real-time (ADR-0003): Socket.IO shares the API's HTTP server and port at `/api/v1/socket.io` (`src/server.ts`). Sockets authenticate with the access token (anonymous allowed) and `join` rooms named `<kind>:<id>`; each kind's join rule is listed in `src/realtime/rooms.ts`. Clients only receive. Emit only after commit: `realtimeTransaction(deps, async (tx, emit) => ...)`, or `afterCommit` for Auction events. Tests use a real `socket.io-client` (`test/support/realtime.ts`).
- Auction lifecycle: the server opens and closes Auctions with the `auction-start` / `auction-close` jobs, plus a recovery sweep at startup and every minute. Every close (end time, Buy Now, Seller) goes through `afterCommit` with an `AUCTION_CLOSED` event, which also queues the `auction-closed` job for after-close work.
- Sales (ADR-0006): the `auction-closed` job opens one Sale per Auction with a Winner (a `sales-sweep` every 5 minutes and at startup covers a lost job), queues `sale-reminder` jobs at 7 and 14 days, and every Sale change is announced after commit on `deps.saleEvents` (subscribers in `src/modules/sales/sale-subscribers.ts`).
- Tests call the real app over HTTP (`createTestApp()`); only the outside world is replaced (recording email outbox, controllable clock, in-memory photo storage, in-memory job queue). No unit tests of internal modules.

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
