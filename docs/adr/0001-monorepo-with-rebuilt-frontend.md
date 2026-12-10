# Monorepo with a rebuilt frontend and a contract-first API

CarDealer previously lived in two repos: a React frontend (`bidding-app-frontend`) and a Spring Boot API (`springboot-bidding-app-api`). The frontend mixed JS and TS, used Redux to cache server data, depended on mock data, and read inconsistent response shapes. The API had no migrations and several security holes. We are replacing both with one pnpm + Turborepo monorepo: `apps/api` (Express), `apps/web` (React), and `packages/contracts` (zod schemas that generate the OpenAPI spec and a typed client). The API is a clean redesign under `/api/v1`, not a copy of the Spring contract: once both ends are rebuilt together, nothing needs that compatibility. The old repos are archived and point here.

## Considered Options

- **Keep two repos, make the new API drop-in compatible with the old frontend.** Rejected: it would preserve the old contract's flaws (errors returned as arrays, three response shapes for one endpoint, an unauthenticated close endpoint) just to avoid touching a frontend we decided to rebuild anyway.
- **Two repos with a published contracts package.** Rejected: the versioning overhead isn't worth it when one person owns both sides.
