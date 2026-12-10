CREATE TABLE "CourseDataSnapshot" (
    "key" VARCHAR(80) NOT NULL,
    "data" JSONB NOT NULL,
    "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
    "complete" BOOLEAN NOT NULL,
    CONSTRAINT "CourseDataSnapshot_pkey" PRIMARY KEY ("key")
);
