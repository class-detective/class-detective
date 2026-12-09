This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## PostgreSQL accounts (Prisma Postgres)

The app uses Prisma ORM 7 and Prisma Postgres for student accounts and login sessions. Copy `.env.example` to `.env.local` and replace the placeholders with the direct (`DATABASE_URL`) and pooled (`DATABASE_URL_POOLED`) connection strings from Prisma Postgres. Keep these secrets out of Git.

```bash
npm ci
npm run db:generate
npm run db:migrate
npm run dev
```

`npm run db:migrate` applies the schema using the direct connection. The app uses the pooled connection at runtime. For deployment, configure both connection strings in the hosting provider's secret settings and run `npm run db:deploy` before starting the app.

## Friends

The friends page stores unique six-digit friend codes and relationships in PostgreSQL. Codes are assigned when accounts are created; existing accounts receive new codes in the six-digit-code migration. Friend requests are persisted as pending records and become mutual friends when accepted; declining, canceling, or removing a connection deletes that record.

## Unit tests

After installing dependencies with `npm ci`, run all unit tests with:

```bash
npm run test:unit
```

The command discovers `*.test.mjs` and `*.test.cjs` files in `scripts/` and runs them with Node's built-in test runner. These tests do not need a running Next.js server, a database connection, or the live UH API. GitHub Actions runs them in a separate **Unit Tests** job alongside ESLint and Playwright. Add new assertion-based unit tests to `scripts/` using the same naming convention. The standalone prerequisite diagnostic scripts print results for manual inspection; they are not CI checks.

## Playwright database

Set `PLAYWRIGHT_DATABASE_URL` and `PLAYWRIGHT_DATABASE_URL_POOLED` in `.env.local` to a dedicated test database. Playwright passes these to its Next.js test server as `DATABASE_URL` and `DATABASE_URL_POOLED`, so test requests use the test database rather than the regular app database. Apply migrations with `npm run db:migrate:playwright`, then run `npm run test:e2e`. Tests may leave records in this database; do not point these variables at development or production data.

The signup form requires a full name, major, email address, and a password between 8 and 128 characters. Email and password confirmation are checked in the browser; the registration endpoint validates account details again on the server. Passwords are stored as salted scrypt hashes, never as plaintext. Sessions are stored in PostgreSQL with only a hash of the random session token and expire after seven days.

`POST /api/auth/register` creates an account and returns its ID, normalized email, profile, and creation time. If you have existing local accounts in `.data/accounts/`, run `npm run db:import-local-accounts` after configuring the database and applying migrations. The import preserves password hashes, skips accounts already present, and leaves the original files untouched. Existing sessions are not imported, so users must log in again.

The login form verifies the password hash, sets a seven-day HTTP-only session cookie, and redirects successful sign-ins to the home page. Logging out revokes the database session. Accounts previously registered in the local `.data/accounts/` folder are not automatically imported into PostgreSQL; users must register again unless those records are migrated separately.

## Course plan storage

Course plans are stored in PostgreSQL through Prisma, with one `CoursePlan` record per account. Set both `DATABASE_URL` (direct connection for migrations) and `DATABASE_URL_POOLED` (runtime connection) in `.env.local` or `.env`, then apply the checked-in migration with:

```bash
npm run db:deploy
```

Prisma loads `.env.local` and `.env` for CLI commands, and the generated Prisma client is refreshed before development and production builds. Course-plan records reference the Prisma-backed `User` model, so deploy the account migrations from PR #78 before this course-plan migration. Planner reads and writes require the migrations to be applied.

## Classes you can take together

On a friend's page, each student can turn on **Share my eligibility**. When both friends share, they can pick a term and subject and see the classes they are both eligible for, computed on the server from both saved transcripts (`lib/friendEligibility.ts`, `lib/sharedEligibility.ts`). Only matching classes are returned, never grades or course history. Classes either student already completed, or that need consent or review, are left out; "After current courses" means one of them is still taking a prerequisite. Sharing is stored per friendship in `FriendEligibilityShare` and is removed with the friendship. Course descriptions are read on the server from UH's class availability API (`lib/courseCatalog.ts`); Playwright points `COURSE_CATALOG_FIXTURE` at `tests/fixtures/course-catalog.json` instead.

## PDF transcripts

`/upload` reads STAR's **Combination Transcript by Semester** (University of Hawaiʻi), saved from the browser with Ctrl+P → **Save as PDF**. Courses from every campus section are included, plus transfer courses accepted with a numbered UH equivalent (recorded as that equivalent, with level `Transfer`); electives, courses not accepted, and the duplicate In-Progress Report are skipped. PDFs made with a PDF printer such as "Adobe PDF" store scrambled text, and the upload explains how to re-save them. The parser is `scripts/pdf-transcript-converter.mjs`; run its tests with `node --test scripts/pdf-transcript.test.mjs`. `tests/fixtures/star-combination-transcript.pdf` uses a fictional student.

## Saved transcripts

Signed-in students can save the transcript they upload on `/upload` to their profile, whether it was a PDF or a CSV. Files are converted in the browser, and only the converted course list (with the original file name and type) is stored, in a `Transcript` record with one per account. Saving again replaces the earlier transcript, and **Remove from profile** deletes it. `/api/transcript` supports `GET`, `PUT` (`{ sourceType: "pdf" | "csv", fileName, transcript }`) and `DELETE`, and validates the transcript on the server. Course eligibility (`/api/eligibility/history`) uses the saved transcript when there is one. Apply the migration with `npm run db:migrate` locally or `npm run db:deploy` when deploying.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
