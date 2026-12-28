-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'COLLECTION';

-- AlterTable
ALTER TABLE "TycoonPlayer" ADD COLUMN     "badge" TEXT,
ADD COLUMN     "completedAt" TIMESTAMP(3);
