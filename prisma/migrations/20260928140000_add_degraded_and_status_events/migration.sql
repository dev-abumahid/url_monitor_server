-- CreateEnum
CREATE TYPE "StatusTransition" AS ENUM ('WENT_DOWN', 'RECOVERED');

-- AlterEnum
ALTER TYPE "ProjectStatus" ADD VALUE 'DEGRADED';

-- CreateTable
CREATE TABLE "StatusEvent" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "checkId" TEXT NOT NULL,
    "transition" "StatusTransition" NOT NULL,
    "fromStatus" "ProjectStatus" NOT NULL,
    "toStatus" "ProjectStatus" NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StatusEvent_checkId_key" ON "StatusEvent"("checkId");

-- CreateIndex
CREATE INDEX "StatusEvent_projectId_occurredAt_idx" ON "StatusEvent"("projectId", "occurredAt" DESC);

-- AddForeignKey
ALTER TABLE "StatusEvent" ADD CONSTRAINT "StatusEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusEvent" ADD CONSTRAINT "StatusEvent_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "MonitoringCheck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

