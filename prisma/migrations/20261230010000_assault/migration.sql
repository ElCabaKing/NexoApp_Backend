-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'ASSAULT';

-- CreateTable
CREATE TABLE "AssaultDefense" (
    "userId" UUID NOT NULL,
    "team" TEXT[],

    CONSTRAINT "AssaultDefense_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AssaultBattle" (
    "id" UUID NOT NULL,
    "attackerId" UUID NOT NULL,
    "defenderId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "won" BOOLEAN NOT NULL,
    "replay" JSONB NOT NULL,

    CONSTRAINT "AssaultBattle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssaultBattle_createdAt_idx" ON "AssaultBattle"("createdAt");

-- AddForeignKey
ALTER TABLE "AssaultDefense" ADD CONSTRAINT "AssaultDefense_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssaultBattle" ADD CONSTRAINT "AssaultBattle_attackerId_fkey" FOREIGN KEY ("attackerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssaultBattle" ADD CONSTRAINT "AssaultBattle_defenderId_fkey" FOREIGN KEY ("defenderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

