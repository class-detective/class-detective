CREATE TABLE "FriendPlanShare" (
    "id" UUID NOT NULL,
    "friendshipId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "semester" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FriendPlanShare_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FriendPlanShare_friendshipId_ownerId_semester_key"
ON "FriendPlanShare"("friendshipId", "ownerId", "semester");
CREATE INDEX "FriendPlanShare_ownerId_idx" ON "FriendPlanShare"("ownerId");

ALTER TABLE "FriendPlanShare"
ADD CONSTRAINT "FriendPlanShare_friendshipId_fkey"
FOREIGN KEY ("friendshipId") REFERENCES "Friendship"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FriendPlanShare"
ADD CONSTRAINT "FriendPlanShare_ownerId_fkey"
FOREIGN KEY ("ownerId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
