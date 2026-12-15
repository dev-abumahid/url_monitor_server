-- Add the new social providers
ALTER TYPE "PROVIDER" ADD VALUE IF NOT EXISTS 'APPLE';
ALTER TYPE "PROVIDER" ADD VALUE IF NOT EXISTS 'TIKTOK';

-- Instagram and TikTok do not expose an email address, so it must be optional
ALTER TABLE "Account" ALTER COLUMN "email" DROP NOT NULL;

-- Stable user id at the social provider
ALTER TABLE "Account" ADD COLUMN "providerId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Account_provider_providerId_key" ON "Account"("provider", "providerId");
