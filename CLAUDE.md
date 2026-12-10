# CarDealer

Car auction marketplace. pnpm + Turborepo monorepo: `apps/api` (Express, Prisma, Postgres), `apps/web` (React), `packages/contracts` (shared zod schemas, OpenAPI). Domain language lives in `GLOSSARY.md`; architectural decisions in `docs/adr/`.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues on roczyno/cardealer (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
