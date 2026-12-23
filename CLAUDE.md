# CarDealer

Car auction marketplace. pnpm + Turborepo monorepo: `apps/api` (Express, Prisma, Postgres), `apps/web` (React), `packages/contracts` (shared zod schemas, OpenAPI). Domain language lives in `GLOSSARY.md`; architectural decisions in `docs/adr/`.

## Development

Node 26, pnpm 10 (pinned in `packageManager`). Postgres is ONE shared Docker container (`cardealer-postgres`, host port 54329) used by every checkout and worktree; never stop or remove it, never touch another worktree's databases.

```sh
cp .env.example .env    # then set ports and database names for this worktree (ticket N: API 41000+N*10, web +1, DBs cardealer_tN / cardealer_tN_test)
pnpm install
pnpm db:up              # start the shared Postgres; no-op if already running
pnpm dev                # db:up, then API (node --watch) and web (Vite) with hot reload; API runs migrations first
pnpm lint && pnpm typecheck && pnpm test   # test = API tests (vitest + supertest, real Postgres)
pnpm e2e                # Playwright: starts its own API + web on API_PORT+2 / WEB_PORT+2 against <db>_e2e
pnpm generate           # contracts -> packages/contracts/openapi.json -> apps/web/src/api/schema.gen.ts
pnpm generate:check     # CI freshness check: fails if generated files are stale
pnpm --filter @cardealer/api db:migrate --name <change>   # create + apply a migration after editing schema.prisma
pnpm db:seed            # sample users + demo marketplace (seller@/bidder@/admin@example.com, password "sample-password"); re-runnable
pnpm admin:create --email <email> [--first-name X --last-name Y]   # promote or create an Admin (the only way to get the ADMIN role)
```

- Layout: `apps/api` (Express, Prisma), `apps/web` (React/Vite), `packages/contracts` (zod schemas + OpenAPI paths), `packages/tsconfig`, `packages/eslint-config`.
- API runs TypeScript natively on Node (no build step): relative imports end in `.ts`, no enums/parameter properties/namespaces (`erasableSyntaxOnly`).
- API tests go through HTTP only: `createTestApp()` in `apps/api/test/support/test-app.ts` builds the real app via the composition root with a recording email outbox, controllable clock and captured logs. Each vitest worker gets its own database copied from the migrated `TEST_DATABASE_URL` template; tables are truncated before every test.
- Operator commands live in `apps/api/src/cli/` (`runCommand` in `command.ts`); tests run them as processes via `runCli()` in `test/support/cli.ts`.
- Test-only API routes live in `apps/api/src/modules/testing/` under `/api/v1/__test__`, mounted only when `NODE_ENV=test`.
- Conventions for adding endpoints, ports/adapters and migrations: see `README.md#development`.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues on roczyno/cardealer (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
