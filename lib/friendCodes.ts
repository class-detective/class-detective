import { randomInt } from "node:crypto";

export function generateFriendCode(): string {
  return randomInt(100_000, 1_000_000).toString();
}
