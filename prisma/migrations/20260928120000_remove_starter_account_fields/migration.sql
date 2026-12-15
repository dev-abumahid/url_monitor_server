-- DropIndex
DROP INDEX "Account_provider_providerId_key";

-- Social-only accounts without an email cannot sign in after the starter
-- features were removed (decision D-7).
DELETE FROM "Account" WHERE "email" IS NULL;

-- AlterTable
ALTER TABLE "Account" DROP COLUMN "lastOtp",
DROP COLUMN "lastOtpSendingTime",
DROP COLUMN "provider",
DROP COLUMN "providerId",
ALTER COLUMN "email" SET NOT NULL;

-- AlterTable
ALTER TABLE "Profile" DROP COLUMN "profilePhoto";

-- DropEnum
DROP TYPE "PROVIDER";
