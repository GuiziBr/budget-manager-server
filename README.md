# Budget Manager Server

[![CI](https://github.com/GuiziBr/budget-manager-server/actions/workflows/ci.yml/badge.svg)](https://github.com/GuiziBr/budget-manager-server/actions/workflows/ci.yml)
[![Biome](https://img.shields.io/badge/Linter-Biome-60a5fa?logo=biome)](https://biomejs.dev)
[![NestJS](https://img.shields.io/badge/Framework-NestJS-e0234e?logo=nestjs)](https://nestjs.com)

Budget Manager Server is a robust backend service for personal budget management. It supports monthly budget periods, expense tracking (including installments and recurring payments), income management, and budget envelopes that pull real-time data from external spend APIs.

---

## 🚀 Tech Stack

- **Framework**: [NestJS](https://nestjs.com/) (v12)
- **Language**: [TypeScript](https://www.typescriptlang.org/)
- **ORM**: [Prisma](https://www.prisma.io/) with **PostgreSQL**
- **Validation**: [Zod](https://zod.dev/) (for environment and data schemas)
- **Tooling**: [Biome](https://biomejs.dev/) (Linting & Formatting)
- **Testing**: [Vitest](https://vitest.dev/)
- **Containerization**: [Docker](https://www.docker.com/) & [Docker Compose](https://docs.docker.com/compose/)

---

## 🛠️ Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v24+ required)
- [Docker](https://www.docker.com/products/docker-desktop/) & [Docker Compose](https://docs.docker.com/compose/install/)

### Quick Start (with Docker)

The easiest way to get started is using Docker Compose:

```bash
# 1. Clone the repository
git clone https://github.com/GuiziBr/budget-manager-server.git
cd budget-manager-server

# 2. Setup your environment
cp .env.example .env

# 3. Spin up the containers (Server + PostgreSQL)
npm run docker:up
```

The server will be available at `http://localhost:3000`.

---

## ⚙️ Configuration

Copy `.env.example` to `.env` and adjust the variables:

| Variable | Description | Default |
|---|---|---|
| `DATABASE_URL` | Prisma/PostgreSQL connection string | `postgresql://admin:admin@localhost:5432/budget-manager?schema=public` |
| `PORT` | Local port for the NestJS server | `3000` |
| `EXPENSE_API_URL` | Base URL of the external expense server used for budget envelope spend | `http://localhost:4000` |
| `EXPENSE_API_KEY` | API key sent to the expense server as `x-api-key` | |
| `BETTER_AUTH_SECRET` | Signs cookies and encrypts sensitive values. At least 32 random characters (`openssl rand -base64 32`). Rotating it invalidates all sessions | |
| `BETTER_AUTH_URL` | Public URL of the auth handler as the browser sees it (the frontend origin, because of the proxy) | `http://localhost:3001` |
| `FRONTEND_ORIGIN` | The only origin allowed to call the API (CORS, trusted origin, CSRF origin check) | `http://localhost:3001` |
| `ADMIN_API_KEY` | Secret for the owner's `/admin/users` API (`x-admin-api-key`). At least 32 random characters, different from `BETTER_AUTH_SECRET`. Server-side only | |
| `SEED_USER_EMAIL`, `SEED_USER_PASSWORD`, `SEED_USER_NAME` | Seed only: the dev admin user the seed creates and attaches all seeded data to (`SEED_USER_NAME` is optional, default `Dev Admin`) | `dev@example.com` |
| `SEED_REGULAR_USER_EMAIL`, `SEED_REGULAR_USER_PASSWORD`, `SEED_REGULAR_USER_NAME` | Seed only, optional (set email and password together): a second dev user with role `user` that owns its own identical copy of the seeded data (`SEED_REGULAR_USER_NAME` default `Dev User`) | `user@example.com` |

See `.env.example` for a complete template. The seed refuses to run when `NODE_ENV=production`.

---

## 🔐 Authentication

Every budget and lookup endpoint requires a signed-in user, and each user sees only their own budget data. Only the sign-in routes (`/api/auth/*`) and the owner's key-protected `/admin/users` API work without a session. Sessions are `HttpOnly` cookies issued by [Better Auth](https://github.com/better-auth/better-auth) inside this server (`/api/auth/*`). The contract for the server and the frontend is in [docs/authentication.md](docs/authentication.md).

- **There is no public sign-up.** The owner creates users by calling the admin API directly (curl or Postman), never through the frontend and never through a proxy:

  ```bash
  # Export the key value from your .env first (curl does not read .env; copy the value without quotes)
  export ADMIN_API_KEY='<value of ADMIN_API_KEY in .env>'

  curl -X POST http://localhost:3002/admin/users \
    -H "x-admin-api-key: $ADMIN_API_KEY" \
    -H "Content-Type: application/json" \
    -d '{ "name": "Ana", "email": "ana@example.com", "password": "a-long-random-passphrase" }'
  ```

  Also available: `GET /admin/users`, `PATCH /admin/users/:id` (name, role, `externalUserId`) and `PATCH /admin/users/:id/password` (reset, signs the user out everywhere).
- **Roles:** `user` (default) and `admin`. Admins additionally create, update and delete the shared lookup tables (categories, payment types, banks, stores); everyone else gets `403` on those writes.
- **Expense server mapping:** set a user's `externalUserId` through the admin API so envelope spend uses that user's data on the expense server. Without it, `spentAmount` is `null`.
- **Local development:** the seed (`npm run seed` or `npm run docker:seed`) creates a dev admin from `SEED_USER_EMAIL` / `SEED_USER_PASSWORD` and attaches all seeded data to it; with `SEED_REGULAR_USER_EMAIL` / `SEED_REGULAR_USER_PASSWORD` set it also creates a plain `user` with an identical copy of the data. Sign in with `POST /api/auth/sign-in/email`. Development databases are reset, not migrated, when `user_id` was introduced.

---

## 📜 Available Scripts

| Script | Description |
|---|---|
| `npm run start:dev` | Start the server in watch mode |
| `npm run build` | Build the project for production |
| `npm run lint` | Run Biome linting and auto-fix |
| `npm run format` | Run Biome formatting and auto-fix |
| `npm run test` | Run unit tests with Vitest |
| `npm run test:watch` | Run tests in watch mode |
| `npm run test:cov` | Generate coverage report |
| `npm run test:e2e` | Run integration tests against the database in `DATABASE_URL_TEST` |
| `npm run test:e2e:local` | Start a throwaway test Postgres, run the integration tests, tear it down |
| `npm run test:e2e:cov` | Integration tests with coverage (`coverage-e2e/`, includes Prisma repositories); uses `DATABASE_URL_TEST` |
| `npm run test:e2e:cov:local` | Same, against a throwaway test Postgres that is started and removed for you |
| `npm run test:e2e:db:up` / `test:e2e:db:down` | Start / remove the throwaway test Postgres only |
| `npm run smoke:local` | Build the app, start it on a throwaway Postgres and run the smoke tests against it |
| `npm run smoke` | Run the smoke tests against a running server (`SMOKE_BASE_URL`, `ADMIN_API_KEY`, `SMOKE_ORIGIN`) |
| `npm run migrate` | Run Prisma migrations locally |
| `npm run docker:up` | Start the full environment with Docker Compose |
| `npm run docker:build` | Rebuild and start Docker containers |
| `npm run docker:down` | Stop and remove Docker containers and volumes |
| `npm run docker:migrate:dev` | Run Prisma migrations inside the Docker container |
| `npm run docker:migrate:deploy` | Deploy migrations inside the Docker container |
| `npm run docker:seed` | Seed the database inside the Docker container |

---

## 🏗️ Architecture

The project follows **Domain-Driven Design (DDD)**:

- **`src/domains/`**: Domain modules — each domain owns its entity, DTOs, abstract repository, service, controller, and module.
- **`src/infra/`**: Infrastructure layer — environment config, `DatabaseService` (Prisma), and Prisma repository implementations.
- **`prisma/`**: Database schema and migrations.
- **`docs/`**: Detailed documentation and [Database Schema design](docs/database_schema.md).

For a deep dive into the database design, see [docs/database_schema.md](docs/database_schema.md).

---

## 🧪 Testing

We use **Vitest** for all testing needs.

```bash
# Run unit tests
npm run test

# Run tests in watch mode
npm run test:watch

# Generate coverage report
npm run test:cov
```

### Integration tests

`test/*.e2e-spec.ts` boot the real `AppModule` and call it over HTTP against a real
PostgreSQL. One command does everything (database in Docker, port 5434, in-memory
storage, removed afterwards):

```bash
npm run test:e2e:local
```

To keep the database up between runs: `npm run test:e2e:db:up`, then
`DATABASE_URL_TEST="postgresql://admin:admin@localhost:5434/budget_manager_test?schema=public" npm run test:e2e`.
The suite creates `budget_manager_test`, applies the migrations and refuses to run
against a database whose name does not contain `test`. It never uses `DATABASE_URL`.

Each spec creates its own users and fixtures (named with a per-run id, removed when
the spec ends), so it needs no seed data and can be re-run on the same database.
Dates are relative to the current month, so the suite does not depend on the day it runs.

### Smoke tests

`test/smoke/` is a short black-box check that a running instance is alive and its
main flows work: `GET /health`, a `401` without a session, every list endpoint, a
bank create/read/update/delete round trip, opening a period and adding then
removing an expense, plus one `400` and one `404`. It imports no app code and needs
no database access.

```bash
npm run smoke:local   # builds, starts node dist/main on a throwaway DB, runs the suite
```

Against any other instance (local, CI or deployed):

```bash
SMOKE_BASE_URL=https://api.example.com \
ADMIN_API_KEY=... \
SMOKE_ORIGIN=https://app.example.com \
npm run smoke
```

- `ADMIN_API_KEY` is the server's owner key. The suite uses it to create a throwaway
  admin user (`smoke-<timestamp>@smoke.test`), then signs in as that user.
- `SMOKE_ORIGIN` must equal the server's `FRONTEND_ORIGIN`: Better Auth rejects
  sign-in from any other origin with `403`.
- The suite deletes the budget data it creates. There is no delete-user endpoint, so
  it resets the throwaway user's password to a random value instead, which locks the
  account; one such user remains per run on a persistent database.
- Use `SMOKE_BASE_URL`, not `BASE_URL`: Vitest overwrites `BASE_URL` with `/`.

### CI

`.github/workflows/ci.yml` runs four parallel jobs on every push and pull request to
`development`:

| Job | What it does | Artifact |
|---|---|---|
| `Secret Scan` | TruffleHog over the full history (verified secrets only) | none |
| `Build & Test` | build, lint, typecheck, unit tests with coverage | `coverage` |
| `Integration` | `npm run test:e2e:cov` against a Postgres service container | `integration-reports` (`.vitest/`, `coverage-e2e/`) |
| `Smoke` | migrates a fresh database, builds, starts `node dist/main`, waits for `GET /health`, runs `npm run smoke` | `smoke-reports` (`.vitest/`, `server.log`) |

A failing assertion in any job fails the check. The Vitest `github-actions` reporter
writes a results table to the run's summary page and annotates failures; open
`index.html` from the downloaded artifact for the full HTML report (a JUnit file is
included too).

To make them gate merges, protect `development` in *Settings > Branches* and require
the status checks **Secret Scan**, **Build & Test**, **Integration** and **Smoke**. A workflow cannot
set this itself, and the check names must stay as they are.

---
