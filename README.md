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

## Course catalog fallback cache

Course Browse, Course Details, Planner search, and shared eligibility can use saved public UH course information during upstream outages. PostgreSQL stores section snapshots by semester, campus, and subject, and department lists by semester and campus. No student records or eligibility results are stored in this cache. Live retrieval remains the default. Successfully retrieved data is returned live even during the 15-minute snapshot write cooldown. Each snapshot key can be refreshed after 15 minutes have elapsed since its last saved retrieval; a complete response can immediately replace a partial snapshot. PostgreSQL enforces this condition atomically across concurrent requests and server instances. Skipped updates preserve the original timestamp and do not extend the cooldown. If retrieval fails, the last saved snapshot is used with its original timestamp; stale enrollment and waitlist counts are hidden. Enrollment-only partial responses can populate a missing snapshot but cannot overwrite a complete one. Responses with missing or inconsistent essential catalog records are not saved; a complete saved snapshot takes precedence over such a response. Empty results never create or overwrite snapshots. If a nonempty snapshot exists, an empty upstream response returns that saved data with its original timestamp. This conservative policy may temporarily show old offerings when a department genuinely becomes empty.

Apply the checked-in migration to each application database using `npm run db:deploy` with the correct direct database URL. For Playwright use `npm run db:migrate:playwright`. Restart development after migration. Cache write failures are logged without interrupting successful live retrieval.

### Populate the cache

With UH responding normally and the application running, execute:

```bash
node scripts/warm-course-cache.mjs http://localhost:3000 202730 MAN ICS MATH ENG
node scripts/warm-course-cache.mjs http://localhost:3000 202730 MAN
node scripts/warm-course-cache.mjs http://localhost:3000 202710 MAN
```

Omit subject codes to warm every department in the selected semester and campus. The script requests one department at a time, pauses between requests, reports whether the API saved a complete or partial snapshot, and stops after repeated upstream failures. The script distinguishes newly saved, retained, already cached, empty, and failed responses. A retained snapshot was not refreshed (for example, during the 15-minute write cooldown). The warmer exits successfully when every requested department has a complete live response and a saved or retained snapshot; it does not force updates during the cooldown. An uncached department cannot be recovered during a total outage. Warming the localhost instance populates the database that localhost uses; to populate production after deploying the migration and code, use the production origin explicitly instead of localhost. Do not run concurrent bulk warmers. Other terms and campuses can be warmed as needed.

### Simulate an outage locally

After successfully warming several departments, stop the local development server. In PowerShell, run:

```powershell
$env:COURSE_DATA_OFFLINE = '1'
npm run dev
```

Browse previously warmed subjects, open Course Details, search in the Planner, and check shared eligibility. Cached results should show the original timestamp and unknown live seat counts. An unwarmed subject should fail normally. Stop the server, run `Remove-Item Env:COURSE_DATA_OFFLINE`, then restart with `npm run dev` to resume live retrieval. The outage flag only applies in development. Playwright uses an isolated future test term to simulate an outage without affecting other test cases.

## Course plan storage

Course plans are stored in PostgreSQL through Prisma, with one `CoursePlan` record per account. Set both `DATABASE_URL` (direct connection for migrations) and `DATABASE_URL_POOLED` (runtime connection) in `.env.local` or `.env`, then apply the checked-in migration with:

```bash
npm run db:deploy
```

Prisma loads `.env.local` and `.env` for CLI commands, and the generated Prisma client is refreshed before development and production builds. Course-plan records reference the Prisma-backed `User` model, so deploy the account migrations from PR #78 before this course-plan migration. Planner reads and writes require the migrations to be applied.

## Classes you can take together

On a friend's page, each student can turn on **Share my eligibility**. When both friends share, they can pick a term and subject and see the classes they are both eligible for, computed on the server from both saved transcripts (`lib/friendEligibility.ts`, `lib/sharedEligibility.ts`). Only matching classes are returned, never grades or course history. Classes either student already completed, or that need consent or review, are left out; "After current courses" means one of them is still taking a prerequisite. Sharing is stored per friendship in `FriendEligibilityShare` and is removed with the friendship. Course descriptions are read on the server from UH's class availability API (`lib/cachedCourseCatalog.ts`); Playwright points `COURSE_CATALOG_FIXTURE` at `tests/fixtures/course-catalog.json` instead.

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
