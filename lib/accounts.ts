import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { getPrismaClient } from "@/lib/prisma";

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
  fullName: string | null = null,
  major: string | null = null
) {
  const passwordSalt = randomBytes(16);
  const passwordHash = await hashPassword(password, passwordSalt);

  try {
    return await getPrismaClient().user.create({
      data: {
        email,
        fullName,
        major,
        passwordHash: passwordHash.toString("hex"),
        passwordSalt: passwordSalt.toString("hex"),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        major: true,
        createdAt: true,
      },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return null;
    }

    throw error;
  }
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
