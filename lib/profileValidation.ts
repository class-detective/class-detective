import { isSupportedMajor } from "./majors";

export type ProfileUpdate = { fullName: string; major: string };

export function validateProfileUpdate(value: unknown): { data: ProfileUpdate } | { error: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { error: "Profile details are required." };
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => key !== "fullName" && key !== "major")) return { error: "Only your display name and major can be updated." };
  const fullName = typeof body.fullName === "string" ? body.fullName.trim().replace(/\s+/g, " ") : "";
  const major = typeof body.major === "string" ? body.major : "";
  if (fullName.length < 2 || fullName.length > 100 || /[\u0000-\u001f\u007f]/.test(fullName)) return { error: "Enter your display name (2–100 characters)." };
  if (!isSupportedMajor(major)) return { error: "Select a valid major." };
  return { data: { fullName, major } };
}
