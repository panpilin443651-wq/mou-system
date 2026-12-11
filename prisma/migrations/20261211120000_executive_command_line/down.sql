ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_commandLineId_fkey";
DROP INDEX IF EXISTS "User_commandLineId_idx";
ALTER TABLE "User" DROP COLUMN IF EXISTS "commandLineId";
