CREATE TABLE "FriendEligibilityShare" (
    "id" UUID NOT NULL,
    "friendshipId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FriendEligibilityShare_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FriendEligibilityShare_friendshipId_ownerId_key"
ON "FriendEligibilityShare"("friendshipId", "ownerId");
CREATE INDEX "FriendEligibilityShare_ownerId_idx" ON "FriendEligibilityShare"("ownerId");

ALTER TABLE "FriendEligibilityShare"
ADD CONSTRAINT "FriendEligibilityShare_friendshipId_fkey"
FOREIGN KEY ("friendshipId") REFERENCES "Friendship"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FriendEligibilityShare"
ADD CONSTRAINT "FriendEligibilityShare_ownerId_fkey"
FOREIGN KEY ("ownerId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
