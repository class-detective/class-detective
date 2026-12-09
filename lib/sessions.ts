import { createHash, randomBytes } from "node:crypto";
import { getPrismaClient } from "@/lib/prisma";

const SESSION_COOKIE = "class_detective_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export type UserSession = {
  userId: string;
  email: string;
  expiresAt: number;
};

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(
  user: Pick<UserSession, "userId" | "email">
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);

  await getPrismaClient().session.create({
    data: {
      tokenHash: hashToken(token),
      userId: user.userId,
      expiresAt,
    },
  });

  return token;
}

export async function verifySessionToken(
  token: string | null
): Promise<UserSession | null> {
  if (!token || !/^[\da-zA-Z_-]{43}$/.test(token)) {
    return null;
  }

  const prisma = getPrismaClient();
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      expiresAt: true,
      user: {
        select: {
          id: true,
          email: true,
        },
      },
    },
  });

  if (!session) {
    return null;
  }

  if (!session.user || session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }

  return {
    userId: session.user.id,
    email: session.user.email,
    expiresAt: Math.floor(session.expiresAt.getTime() / 1000),
  };
}

export async function revokeSessionToken(token: string | null): Promise<void> {
  if (!token || !/^[\da-zA-Z_-]{43}$/.test(token)) {
    return;
  }

  await getPrismaClient().session.deleteMany({
    where: { tokenHash: hashToken(token) },
  });
}

export function getSessionToken(request: Request): string | null {
  const cookies = request.headers.get("cookie")?.split(";") ?? [];
  const sessionCookie = cookies
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));

  return sessionCookie?.slice(SESSION_COOKIE.length + 1) || null;
}

export function createSessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";

  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`;
}

export function clearSessionCookie(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";

  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}
