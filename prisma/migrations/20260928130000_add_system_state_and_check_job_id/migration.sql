-- AlterTable
ALTER TABLE "MonitoringCheck" ADD COLUMN     "jobId" TEXT;

-- CreateTable
CREATE TABLE "SystemState" (
    "key" TEXT NOT NULL,
    "value" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemState_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "MonitoringCheck_jobId_key" ON "MonitoringCheck"("jobId");

-- CreateIndex
CREATE INDEX "MonitoringCheck_checkedAt_idx" ON "MonitoringCheck"("checkedAt");

