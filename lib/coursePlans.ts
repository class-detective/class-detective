import type { Prisma } from "@/lib/generated/prisma/client";
import type { SemesterPlan } from "@/app/planner/types";
import { isSemesterPlanList } from "@/app/planner/planValidation";
import { getPrismaClient } from "./prisma";

export async function getCoursePlan(userId: string): Promise<SemesterPlan[]> {
  const record = await getPrismaClient().coursePlan.findUnique({
    where: { userId },
    select: { semesters: true },
  });

  if (!record) return [];
  if (!isSemesterPlanList(record.semesters)) {
    throw new Error("Stored course plan has an invalid format.");
  }

  return record.semesters;
}

export async function saveCoursePlan(
  userId: string,
  semesters: SemesterPlan[]
): Promise<void> {
  await getPrismaClient().coursePlan.upsert({
    where: { userId },
    create: {
      userId,
      semesters: semesters as Prisma.InputJsonValue,
    },
    update: {
      semesters: semesters as Prisma.InputJsonValue,
    },
  });
}
