import { getPrismaClient } from "./prisma";
import { COURSE_CACHE_WRITE_COOLDOWN_MS, type Snapshot, type SnapshotStore } from "./courseSnapshot";

export function courseSnapshotStore<T>(isData: (value: unknown) => value is T, getClient = getPrismaClient): SnapshotStore<T> {
  return {
    async read(key) {
      const rows = await getClient().$queryRaw<Snapshot<unknown>[]>`
        SELECT "data", "fetchedAt", "complete" FROM "CourseDataSnapshot" WHERE "key" = ${key}
      `;
      const row = rows[0];
      if (!row || !isData(row.data) || (Array.isArray(row.data) && row.data.length === 0)) return null;
      return { ...row, data: row.data };
    },
    async write(key, snapshot) {
      if (!isData(snapshot.data) || (Array.isArray(snapshot.data) && snapshot.data.length === 0)) return false;
      const prisma = getClient();
      const refreshCutoff = new Date(snapshot.fetchedAt.getTime() - COURSE_CACHE_WRITE_COOLDOWN_MS);
      const updated = await prisma.$executeRaw`
        INSERT INTO "CourseDataSnapshot" ("key", "data", "fetchedAt", "complete")
        VALUES (${key}, ${JSON.stringify(snapshot.data)}::jsonb, ${snapshot.fetchedAt}, ${snapshot.complete})
        ON CONFLICT ("key") DO UPDATE SET
          "data" = EXCLUDED."data", "fetchedAt" = EXCLUDED."fetchedAt", "complete" = EXCLUDED."complete"
        WHERE (EXCLUDED."complete" AND NOT "CourseDataSnapshot"."complete")
           OR (EXCLUDED."complete" = "CourseDataSnapshot"."complete"
               AND "CourseDataSnapshot"."fetchedAt" <= ${refreshCutoff})
      `;
      return updated > 0;
    },
  };
}
