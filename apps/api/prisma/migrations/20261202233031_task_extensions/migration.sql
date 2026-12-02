-- AlterTable
ALTER TABLE "studio_settings" ADD COLUMN     "extensionDaysPerMonth" INTEGER NOT NULL DEFAULT 4;

-- CreateTable
CREATE TABLE "task_extensions" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "userId" UUID,
    "days" INTEGER NOT NULL,
    "oldDeadline" TIMESTAMP(3) NOT NULL,
    "newDeadline" TIMESTAMP(3) NOT NULL,
    "period" VARCHAR(7) NOT NULL,
    "granted" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "shiftedTaskIds" UUID[],
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_extensions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_extensions_userId_period_idx" ON "task_extensions"("userId", "period");

-- CreateIndex
CREATE INDEX "task_extensions_taskId_idx" ON "task_extensions"("taskId");

-- CreateIndex
CREATE INDEX "task_extensions_period_idx" ON "task_extensions"("period");

-- AddForeignKey
ALTER TABLE "task_extensions" ADD CONSTRAINT "task_extensions_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_extensions" ADD CONSTRAINT "task_extensions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_extensions" ADD CONSTRAINT "task_extensions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
