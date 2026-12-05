DO $$
BEGIN
    IF (SELECT count(*) FROM "User") > 900000 THEN
        RAISE EXCEPTION 'Cannot assign unique six-digit friend codes to more than 900000 accounts.';
    END IF;
END
$$;

DROP INDEX "User_friendCode_key";

ALTER TABLE "User"
ALTER COLUMN "friendCode" TYPE CHAR(6)
USING NULL::CHAR(6);

DO $$
DECLARE
    account_id UUID;
    candidate_code TEXT;
BEGIN
    FOR account_id IN
        SELECT "id" FROM "User" ORDER BY gen_random_uuid()
    LOOP
        LOOP
            candidate_code := (floor(random() * 900000)::INTEGER + 100000)::TEXT;
            EXIT WHEN NOT EXISTS (
                SELECT 1 FROM "User" WHERE "friendCode" = candidate_code
            );
        END LOOP;

        UPDATE "User"
        SET "friendCode" = candidate_code
        WHERE "id" = account_id;
    END LOOP;
END
$$;

ALTER TABLE "User"
ALTER COLUMN "friendCode" SET NOT NULL;

CREATE UNIQUE INDEX "User_friendCode_key" ON "User"("friendCode");
