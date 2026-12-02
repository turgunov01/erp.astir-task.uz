-- CreateEnum
CREATE TYPE "EquipmentKind" AS ENUM ('WORKSTATION', 'LAPTOP', 'MOTHERBOARD', 'CPU', 'RAM', 'GPU', 'SSD', 'HDD', 'PSU', 'CASE', 'MONITOR', 'KEYBOARD', 'MOUSE', 'TABLET', 'HEADPHONES', 'SPEAKERS', 'WEBCAM', 'PRINTER', 'UPS', 'NETWORK', 'CABLE', 'OTHER');

-- CreateEnum
CREATE TYPE "EquipmentStatus" AS ENUM ('WORKING', 'REPAIR', 'RETIRED');

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "address" VARCHAR(300),
ADD COLUMN     "level" VARCHAR(40),
ADD COLUMN     "phone2" VARCHAR(40),
ADD COLUMN     "probationEndsAt" DATE,
ADD COLUMN     "skills" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "equipment" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "EquipmentKind" NOT NULL DEFAULT 'OTHER',
    "inventoryNumber" TEXT,
    "serialNumber" TEXT,
    "specs" TEXT,
    "status" "EquipmentStatus" NOT NULL DEFAULT 'WORKING',
    "employeeId" UUID,
    "parentId" UUID,
    "purchasedAt" DATE,
    "cost" DECIMAL(14,2),
    "currency" VARCHAR(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "equipment_inventoryNumber_key" ON "equipment"("inventoryNumber");

-- CreateIndex
CREATE INDEX "equipment_employeeId_idx" ON "equipment"("employeeId");

-- CreateIndex
CREATE INDEX "equipment_parentId_idx" ON "equipment"("parentId");

-- CreateIndex
CREATE INDEX "equipment_kind_idx" ON "equipment"("kind");

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "equipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
