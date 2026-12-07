CREATE TABLE "Transcript" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sourceType" VARCHAR(3) NOT NULL,
    "fileName" VARCHAR(255) NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Transcript_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Transcript_sourceType_check" CHECK ("sourceType" IN ('pdf', 'csv'))
);

CREATE UNIQUE INDEX "Transcript_userId_key" ON "Transcript"("userId");

ALTER TABLE "Transcript"
ADD CONSTRAINT "Transcript_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
