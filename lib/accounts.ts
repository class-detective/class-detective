import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { getPrismaClient } from "@/lib/prisma";
import { generateFriendCode } from "@/lib/friendCodes";

const FRIEND_CODE_ATTEMPTS = 10;

function hashPassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, key) => {
      if (error) {
        reject(error);
      } else {
        resolve(key);
      }
    });
  });
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

export async function registerAccount(
  email: string,
  password: string,
  fullName: string,
  major: string
) {
  const passwordSalt = randomBytes(16);
  const passwordHash = await hashPassword(password, passwordSalt);
  const prisma = getPrismaClient();

  for (let attempt = 0; attempt < FRIEND_CODE_ATTEMPTS; attempt += 1) {
    const friendCode = generateFriendCode();

    try {
      return await prisma.user.create({
        data: {
          email,
          fullName,
          major,
          friendCode,
          passwordHash: passwordHash.toString("hex"),
          passwordSalt: passwordSalt.toString("hex"),
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          major: true,
          friendCode: true,
          createdAt: true,
        },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const existingAccount = await prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (existingAccount) {
        return null;
      }

      const existingFriendCode = await prisma.user.findUnique({
        where: { friendCode },
        select: { id: true },
      });
      if (!existingFriendCode) {
        throw error;
      }
    }
  }

  throw new Error("Unable to allocate a unique friend code. Please try again.");
}

export async function verifyAccountCredentials(email: string, password: string) {
  const account = await getPrismaClient().user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      passwordSalt: true,
    },
  });

  if (!account) {
    await hashPassword(password, Buffer.alloc(16));
    return null;
  }

  const expectedHash = Buffer.from(account.passwordHash, "hex");
  const actualHash = await hashPassword(
    password,
    Buffer.from(account.passwordSalt, "hex")
  );

  if (!timingSafeEqual(actualHash, expectedHash)) {
    return null;
  }

  return { id: account.id, email: account.email };
}

export async function getAccountProfile(email: string) {
  return getPrismaClient().user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      fullName: true,
      major: true,
    },
  });
}
