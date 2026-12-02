-- AlterEnum
ALTER TYPE "PayrollEntryType" ADD VALUE 'PIECE_WORK';

-- AlterEnum
ALTER TYPE "PayrollEntrySource" ADD VALUE 'TASK';

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "grade" VARCHAR(2),
ADD COLUMN     "price" DECIMAL(14,2),
ADD COLUMN     "priceCurrency" VARCHAR(3);

-- AlterTable
ALTER TABLE "payroll_entries" ADD COLUMN     "taskId" UUID;

-- CreateTable
CREATE TABLE "stage_rates" (
    "id" UUID NOT NULL,
    "stageId" UUID NOT NULL,
    "grade" VARCHAR(2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stage_rates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stage_rates_stageId_grade_key" ON "stage_rates"("stageId", "grade");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_entries_taskId_key" ON "payroll_entries"("taskId");

-- AddForeignKey
ALTER TABLE "stage_rates" ADD CONSTRAINT "stage_rates_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "project_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
