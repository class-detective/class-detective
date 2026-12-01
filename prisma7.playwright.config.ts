import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ path: [".env.local", ".env"] });

const url = process.env["PLAYWRIGHT_DATABASE_URL"];

if (!url) {
  throw new Error(
    "PLAYWRIGHT_DATABASE_URL is not configured. Add the direct test database URL to .env.local."
  );
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url,
  },
});
