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

## Student registration

The signup form requires an email address and a password between 8 and 128 characters. Email and password confirmation are checked in the browser; the registration endpoint validates the account details again on the server.

`POST /api/auth/register` creates an account and returns its ID, normalized email, and creation time. Passwords are stored as salted scrypt hashes in `.data/accounts/`, which is excluded from Git. This local file store is suitable for development, not multi-instance or serverless production deployments; use a managed database before deploying registration at scale.

The login form verifies those hashes, creates a random seven-day HTTP-only session cookie, and redirects successful sign-ins to the home page. Session records are stored in `.data/sessions/` and are revoked when the user logs out.

## Course plan storage

Course plans are stored in PostgreSQL through Prisma, with one `CoursePlan` record per account. Set both `DATABASE_URL` (direct connection for migrations) and `DATABASE_URL_POOLED` (runtime connection) in `.env.local` or `.env`, then apply the checked-in migration with:

```bash
npm run db:deploy
```

Prisma loads `.env.local` and `.env` for CLI commands, and the generated Prisma client is refreshed before development and production builds. Course-plan records reference the Prisma-backed `User` model, so deploy the account migrations from PR #78 before this course-plan migration. Planner reads and writes require the migrations to be applied.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
