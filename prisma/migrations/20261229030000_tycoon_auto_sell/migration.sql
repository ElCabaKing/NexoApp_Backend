-- AlterTable
ALTER TABLE "TycoonDiscovery" ADD COLUMN     "autoSell" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TycoonPlayer" ADD COLUMN     "autoSell" TEXT NOT NULL DEFAULT 'OFF';
