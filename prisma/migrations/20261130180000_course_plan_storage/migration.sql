CREATE TABLE "CoursePlan" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "semesters" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CoursePlan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CoursePlan_userId_key" ON "CoursePlan"("userId");

ALTER TABLE "CoursePlan"
ADD CONSTRAINT "CoursePlan_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
