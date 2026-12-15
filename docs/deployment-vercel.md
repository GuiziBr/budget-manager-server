# Deploying to Vercel

The API runs as one Vercel Function (`api/index.js`) with Neon Postgres.

Vercel's runtime cannot `require()` ES modules, which `@nestjs/config` and
`better-auth` are. So the function is a single CommonJS bundle built by
`webpack.vercel.config.js` (`npm run build:vercel`) from `src/vercel.ts`, with
those packages compiled in. `vercel.json` rewrites every path to the function.
`src/main.ts` is unchanged and still used for local and Docker runs.

## Setup

1. Import the repo in Vercel. Framework preset: **Other**. Leave the build
   command, output directory and install command on their defaults; `vercel.json`
   sets them.
2. Add Neon from the Vercel Marketplace (Storage tab). It injects
   `DATABASE_URL` (pooled, used at runtime) and `DATABASE_URL_UNPOOLED`
   (direct, used by `prisma migrate deploy`).
3. Set the remaining environment variables (Production and Preview):

   | Variable | Value |
   |---|---|
   | `EXPENSE_API_URL` / `EXPENSE_API_KEY` | the hosted spend API |
   | `BETTER_AUTH_SECRET` | `openssl rand -base64 32` |
   | `BETTER_AUTH_URL` | public URL of the auth handler (see `docs/authentication.md`) |
   | `FRONTEND_ORIGIN` | frontend origin, no path |
   | `ADMIN_API_KEY` | 32+ chars, different from `BETTER_AUTH_SECRET` |

4. Deploy. The `vercel-build` script runs `prisma generate`,
   `prisma migrate deploy` and `npm run build:vercel`.

## Notes

- Node is pinned to 24.x through `engines` (the ESM `require()` setup needs 24+).
- Create the first user through `/admin/users` (`x-admin-api-key`); do not run
  the seed against production (it refuses when `NODE_ENV=production`).
- Better Auth's rate limiter keeps its counters in memory by default, which is
  per function instance on Vercel. Switch it to database storage if the sign-in
  limit must hold across instances.
- If the frontend is on a different site than the API, session cookies need
  `SameSite=None; Secure` and matching trusted origins.
