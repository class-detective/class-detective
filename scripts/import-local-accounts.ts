import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { config } from "dotenv";
import { getPrismaClient } from "@/lib/prisma";
import { generateFriendCode } from "@/lib/friendCodes";

config({ path: [".env.local", ".env"], quiet: true });

type LocalAccount = {
  id: string;
  email: string;
  fullName: string | null;
  major: string | null;
  passwordHash: string;
  passwordSalt: string;
  createdAt: Date;
};

function isLocalAccount(value: unknown): value is Omit<LocalAccount, "createdAt"> & {
  createdAt: string;
} {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const account = value as Record<string, unknown>;

  return (
    typeof account.id === "string" &&
    typeof account.email === "string" &&
    (account.fullName === undefined || typeof account.fullName === "string") &&
    (account.major === undefined || typeof account.major === "string") &&
    typeof account.passwordHash === "string" &&
    /^[\da-f]{128}$/i.test(account.passwordHash) &&
    typeof account.passwordSalt === "string" &&
    /^[\da-f]{32}$/i.test(account.passwordSalt) &&
    typeof account.createdAt === "string" &&
    !Number.isNaN(Date.parse(account.createdAt))
  );
}

async function main() {
  const accountsDirectory = join(process.cwd(), ".data", "accounts");
  let filenames: string[];

  try {
    filenames = await readdir(accountsDirectory);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      console.log("No local account files found; nothing to import.");
      return;
    }

    throw error;
  }

  const accountFiles = filenames.filter((filename) => filename.endsWith(".json"));
  const accounts: LocalAccount[] = [];

  for (const filename of accountFiles) {
    const filePath = join(accountsDirectory, filename);
    let value: unknown;

    try {
      value = JSON.parse(await readFile(filePath, "utf8"));
    } catch (error) {
      throw new Error(`Could not read local account record ${filename}.`, {
        cause: error,
      });
    }

    if (!isLocalAccount(value)) {
      throw new Error(`Local account record ${filename} has an invalid format.`);
    }

    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email) ||
      value.email.length > 254
    ) {
      throw new Error(`Local account record ${filename} has an invalid email.`);
    }

    accounts.push({
      ...value,
      email: value.email.trim().toLowerCase(),
      fullName: value.fullName ?? null,
      major: value.major ?? null,
      createdAt: new Date(value.createdAt),
    });
  }

  if (accounts.length === 0) {
    console.log("No local account files found; nothing to import.");
    return;
  }

  const prisma = getPrismaClient();

  try {
    const existingCodes = await prisma.user.findMany({
      select: { friendCode: true },
    });
    const usedCodes = new Set(existingCodes.map(({ friendCode }) => friendCode));
    const accountsWithFriendCodes = accounts.map((account) => {
      let friendCode = generateFriendCode();
      while (usedCodes.has(friendCode)) {
        friendCode = generateFriendCode();
      }
      usedCodes.add(friendCode);
      return { ...account, friendCode };
    });

    const result = await prisma.user.createMany({
      data: accountsWithFriendCodes,
      skipDuplicates: true,
    });

    console.log(
      `Imported ${result.count} of ${accounts.length} local accounts. Existing accounts were left unchanged.`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .catch((error: unknown) => {
    console.error("Local account import failed:", error);
    process.exitCode = 1;
  });
