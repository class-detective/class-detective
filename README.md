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

## PostgreSQL accounts (Neon)

The app uses Prisma ORM 7 and Neon PostgreSQL for student accounts and login sessions. Neon is recommended here for its pooled serverless runtime connection and direct migration connection. Create a Neon project, then copy `.env.example` to `.env.local` and replace both placeholders with the project's pooled (`DATABASE_URL`) and direct (`DATABASE_URL_UNPOOLED`) connection strings. Keep these secrets out of Git.

```bash
npm ci
npm run db:generate
npm run db:migrate
npm run dev
```

`npm run db:migrate` applies the schema using the direct connection. For deployment, configure both connection strings in the hosting provider's secret settings and run `npm run db:deploy` before starting the app.

The signup form requires an email address and a password between 8 and 128 characters. Email and password confirmation are checked in the browser; the registration endpoint validates the account details again on the server. Passwords are stored as salted scrypt hashes, never as plaintext. Sessions are stored in PostgreSQL with only a hash of the random session token and expire after seven days.

`POST /api/auth/register` creates an account and returns its ID, normalized email, and creation time. If you have existing local accounts in `.data/accounts/`, run `npm run db:import-local-accounts` after configuring the database and applying migrations. The import preserves password hashes, skips accounts already present, and leaves the original files untouched. Existing sessions are not imported, so users must log in again.

The login form verifies the password hash, sets a seven-day HTTP-only session cookie, and redirects successful sign-ins to the home page. Logging out revokes the database session. Accounts previously registered in the local `.data/accounts/` folder are not automatically imported into PostgreSQL; users must register again unless those records are migrated separately.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
