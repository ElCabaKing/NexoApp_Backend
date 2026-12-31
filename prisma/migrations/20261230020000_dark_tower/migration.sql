-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'TOWER';

-- CreateTable
CREATE TABLE "TowerRun" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "week" INTEGER NOT NULL,
    "rules" INTEGER NOT NULL,
    "setup" JSONB NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "won" BOOLEAN NOT NULL DEFAULT false,
    "floor" INTEGER NOT NULL DEFAULT 0,
    "score" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TowerRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TowerBoon" (
    "userId" UUID NOT NULL,
    "week" INTEGER NOT NULL,
    "boon" TEXT NOT NULL,

    CONSTRAINT "TowerBoon_pkey" PRIMARY KEY ("userId","week")
);

-- CreateIndex
CREATE INDEX "TowerRun_week_score_idx" ON "TowerRun"("week", "score");

-- CreateIndex
CREATE INDEX "TowerRun_userId_week_idx" ON "TowerRun"("userId", "week");

-- AddForeignKey
ALTER TABLE "TowerRun" ADD CONSTRAINT "TowerRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TowerBoon" ADD CONSTRAINT "TowerBoon_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

