-- CreateEnum
CREATE TYPE "CheckTarget" AS ENUM ('HEALTH', 'LIVE');

-- AlterTable
ALTER TABLE "MonitoringCheck" ADD COLUMN     "target" "CheckTarget" NOT NULL DEFAULT 'HEALTH';

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "liveLastCheckedAt" TIMESTAMPTZ(3),
ADD COLUMN     "liveLastErrorMessage" VARCHAR(500),
ADD COLUMN     "liveResponseTimeMs" INTEGER,
ADD COLUMN     "liveStatus" "ProjectStatus" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "liveStatusCode" INTEGER,
ADD COLUMN     "monitorLiveUrl" BOOLEAN NOT NULL DEFAULT false;

