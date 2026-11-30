import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/lib/generated/prisma/client";

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

export function getPrismaClient(): PrismaClient {
  if (!process.env.DATABASE_URL_POOLED) {
    throw new Error(
      "DATABASE_URL_POOLED is not configured. Add your pooled Prisma Postgres connection string to .env.local."
    );
  }

  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL_POOLED,
      }),
    });
  }

  return globalForPrisma.prisma;
}
