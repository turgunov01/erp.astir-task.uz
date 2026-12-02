-- AlterTable
ALTER TABLE "project_stages" ADD COLUMN     "expectedFileKindIds" UUID[] DEFAULT ARRAY[]::UUID[];

-- CreateTable
CREATE TABLE "file_kinds" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "extensions" TEXT[],
    "color" VARCHAR(7),
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "file_kinds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "file_kinds_name_key" ON "file_kinds"("name");

-- Starting catalogue: the kinds the old system knew, editable in Settings.
INSERT INTO "file_kinds" ("id", "name", "extensions", "color", "order", "updatedAt") VALUES
  (gen_random_uuid(), 'Maya', ARRAY['ma','mb'], '#0ea5e9', 1, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Blender', ARRAY['blend'], '#f97316', 2, CURRENT_TIMESTAMP),
  (gen_random_uuid(), '3ds Max', ARRAY['max'], '#14b8a6', 3, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Houdini', ARRAY['hip','hipnc','hiplc'], '#ea580c', 4, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'ZBrush', ARRAY['ztl','zpr'], '#71717a', 5, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Substance', ARRAY['spp','sbs','sbsar'], '#ef4444', 6, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Nuke', ARRAY['nk','nknc'], '#eab308', 7, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'After Effects', ARRAY['aep'], '#8b5cf6', 8, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Premiere / DaVinci', ARRAY['prproj','drp'], '#6366f1', 9, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Photoshop', ARRAY['psd','psb'], '#3b82f6', 10, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Animate / Flash', ARRAY['fla','xfl'], '#dc2626', 11, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Toon Boom', ARRAY['xstage','tbp'], '#22c55e', 12, CURRENT_TIMESTAMP),
  (gen_random_uuid(), '3D exchange', ARRAY['fbx','obj','abc','usd','usda','usdc','glb','gltf'], '#64748b', 13, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Image / texture', ARRAY['png','jpg','jpeg','tif','tiff','exr','tga','webp'], '#10b981', 14, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Video', ARRAY['mp4','mov','avi','mkv','webm'], '#a855f7', 15, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Audio', ARRAY['wav','mp3','aac','flac'], '#ec4899', 16, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Document', ARRAY['pdf','doc','docx','txt','xlsx'], '#78716c', 17, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Archive', ARRAY['zip','rar','7z'], '#525252', 18, CURRENT_TIMESTAMP);