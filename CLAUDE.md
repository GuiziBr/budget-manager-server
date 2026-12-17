# CLAUDE.md — Budget Manager Server

## Project Overview

NestJS backend for personal budget management. Supports monthly budget periods, expense tracking (one-time, installments, recurring), income management, and budget envelopes backed by an external spend API.

## Tech Stack

- **Framework**: NestJS v12
- **Language**: TypeScript v6
- **Auth**: Better Auth (`better-auth`, `@thallesp/nestjs-better-auth`), cookie sessions stored in PostgreSQL
- **ORM**: Prisma v7 with PostgreSQL (via `@prisma/adapter-pg`)
- **Validation**: Zod (environment schema + request body/param validation via `ZodValidationPipe`)
- **Testing**: Vitest
- **Linting/Formatting**: Biome
- **Containerization**: Docker + Docker Compose

## Common Commands

```bash
npm run start:dev       # start with watch mode
npm run test            # run unit tests
npm run test:cov        # run unit tests with coverage
npm run lint            # lint with Biome (read-only)
npm run check           # lint + format check with Biome (read-only)
npm run fix             # lint + format and auto-fix with Biome
npm run typecheck       # type-check with tsc (no emit)
npm run migrate         # run Prisma migrations locally
npm run docker:up       # start server + PostgreSQL via Docker Compose
```

## Architecture — Domain-Driven Design (DDD)

### Folder Structure

```
src/
  domains/
    <domain>/
      entities/         # domain entity class
      dtos/             # CreateDto, UpdateDto, and their Zod schemas
      repositories/     # abstract repository class
      <domain>.service.ts
      <domain>.service.spec.ts
      <domain>.controller.ts
      <domain>.controller.spec.ts
      <domain>.module.ts
  infra/
    env.ts              # Zod environment schema
    auth/               # Better Auth setup: auth.factory.ts, AuthModule, origin guard, user-id decorator, middlewares
    infra.module.ts     # exports DatabaseService
    pipes/
      zod-validation.pipe.ts       # reusable ZodValidationPipe
      zod-validation.pipe.spec.ts
    database/
      database.service.ts                        # extends PrismaClient
      prisma/
        repositories/
          prisma-<domain>.repository.ts          # Prisma implementation
```

### Layer Rules

- **Controller** — communicates with the service layer only; never imports repositories
- **Service** — injects the abstract repository; has no knowledge of Prisma; uses NestJS `Logger`
- **Abstract Repository** — defines the contract (methods, signatures) as an abstract class
- **Prisma Repository** — implements the abstract class; lives in `src/infra/database/prisma/repositories/`
- **Module** — binds the abstract repository to its Prisma implementation via DI: `{ provide: CategoryRepository, useClass: PrismaCategoryRepository }`; imports `InfraModule` to access `DatabaseService`

### Naming Conventions

- Files: `kebab-case` (e.g., `category.service.ts`, `prisma-category.repository.ts`)
- Classes: `PascalCase`
- Database columns: `snake_case` (mapped via Prisma `@map`)
- Path alias: use `@/` for any import that crosses folder boundaries (e.g., `@/domains/category/...`, `@/infra/...`); keep `./` only for same-directory imports

## Authentication & Authorization

Full contract in `docs/authentication.md`. Rules for code:

- **Everything is protected.** `AuthModule` registers a global `AuthGuard`; a new controller is protected automatically. Opt out only with `@AllowAnonymous()`, and today only `AdminUsersController` (it has its own `AdminApiKeyGuard`) and `HealthController` (`GET /health`, returns no data) do. A global `OriginGuard` also checks `Origin` and the JSON content type on state-changing requests.
- **The user comes from the session, never from the client.** Controllers take the user id with the `@UserId()` decorator (`src/infra/auth/user-id.decorator.ts`) and pass `userId` down. Never read a `userId` from a body, query or param.
- **Tenancy.** Every method of a repository for a user-owned table (`budget_periods`, `budget_envelopes`, `expenses`, `installment_groups`, `recurring_expenses`, `incomes`) takes `userId` and filters on it together with `deletedAt: null`. Another user's record is a `404`, never a `403`. Ids in payloads that point at user-owned rows are ownership-checked too. A new user-owned domain needs a cross-tenant case in `test/tenancy.e2e-spec.ts`.
- **Lookups are global** (`categories`, `payment_types`, `banks`, `stores`: no `user_id`). Reads are open to any signed-in user; `POST`, `PATCH` and `DELETE` carry `@Roles(["admin"])`. Their delete guard must stay **unscoped by user** so an admin cannot delete a lookup another user still uses.
- **Better Auth tables** (`users`, `sessions`, `accounts`, `verifications`) are managed by the library and are an exception to soft delete: no `deletedAt`.
- **No public sign-up.** Users are created by the owner through `/admin/users` (`x-admin-api-key`). Better Auth's own `/api/auth/admin/*` routes are blocked (404) and must stay unreachable.
- **ESM-only packages.** `better-auth` and `@thallesp/nestjs-better-auth` are ESM-only while the app is CommonJS (webpack build, `ts-node` seed); this works on Node 24+ through `require()` of ES modules.

## Adding a New Domain

1. Create `src/domains/<domain>/entities/<domain>.entity.ts` — plain TS class
2. Create `src/domains/<domain>/dtos/create-<domain>.dto.ts` and `update-<domain>.dto.ts` — each exports a Zod schema and an inferred type (no class needed)
3. Create `src/domains/<domain>/repositories/<domain>.repository.ts` — abstract class
4. Create `src/infra/database/prisma/repositories/prisma-<domain>.repository.ts` — Prisma implementation
5. Create `src/domains/<domain>/<domain>.service.ts` — injects abstract repo, uses `Logger`
6. Create `src/domains/<domain>/<domain>.controller.ts` — injects service only
7. Create `src/domains/<domain>/<domain>.module.ts` — wires everything, imports `InfraModule`
8. Add the new module to `src/app.module.ts`
9. Write `<domain>.service.spec.ts` and `<domain>.controller.spec.ts`
10. If the domain is user-owned, add `user_id` (FK to `users.id`) to its table, scope every repository method by `userId`, and add a cross-tenant e2e case

## Testing

- Unit tests use **Vitest** with `vi.fn()` mocks — no `@nestjs/testing` module
- Service tests: mock the abstract repository
- Controller tests: mock the service
- Prisma repository implementations are **excluded from coverage** — they require a real DB and belong in e2e/integration tests
- Coverage provider: `v8` (configured in `vitest.config.ts`)

## Database

- All models have `deletedAt DateTime?` — use **soft delete** everywhere (set `deletedAt = new Date()`)
- All queries must filter `where: { deletedAt: null }`
- Schema: `prisma/schema.prisma`; migrations: `prisma/migrations/`
- `DatabaseService` extends `PrismaClient` directly and is provided by `InfraModule`

## Validation

- `ZodValidationPipe` lives in `src/infra/pipes/` and is reused across all domains
- Apply it per-parameter: `@Body(new ZodValidationPipe(schema))` for bodies, `@Param("id", new ZodValidationPipe(schema))` for route params
- DTOs are Zod schemas + `z.infer<>` types — no classes, no decorators
- UUID params use `z.uuid()` — invalid IDs return `400` before reaching the service
- Validation errors are returned as `error.issues` (Zod v4 — `format()` and `flatten()` are deprecated)

## Key Design Decisions

- `NotFoundException` is thrown by the **service** (not the repository) when a record is not found
- Soft delete is enforced in the **Prisma repository** — the service calls `delete()` on the abstract repo without knowing the implementation detail
- The service calls `findById()` before `update()` and `delete()` to validate existence and surface a clean 404 before attempting the mutation
