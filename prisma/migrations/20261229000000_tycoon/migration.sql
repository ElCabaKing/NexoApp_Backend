-- CreateTable
CREATE TABLE "TycoonPlayer" (
    "userId" UUID NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "coins" BIGINT NOT NULL DEFAULT 0,
    "accrued" BIGINT NOT NULL DEFAULT 0,
    "settledAt" TIMESTAMP(3) NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL,
    "freeBoxAt" TIMESTAMP(3) NOT NULL,
    "doubleUntil" TIMESTAMP(3),
    "guaranteed" BOOLEAN NOT NULL DEFAULT true,
    "doubleItems" INTEGER NOT NULL DEFAULT 0,
    "hoursItems" INTEGER NOT NULL DEFAULT 0,
    "slotsLevel" INTEGER NOT NULL DEFAULT 0,
    "luckLevel" INTEGER NOT NULL DEFAULT 0,
    "incomeLevel" INTEGER NOT NULL DEFAULT 0,
    "storageLevel" INTEGER NOT NULL DEFAULT 0,
    "freeBoxLevel" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TycoonPlayer_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "TycoonUnit" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "character" TEXT NOT NULL,
    "variant" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TycoonUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TycoonDiscovery" (
    "userId" UUID NOT NULL,
    "character" TEXT NOT NULL,
    "variant" TEXT NOT NULL,

    CONSTRAINT "TycoonDiscovery_pkey" PRIMARY KEY ("userId","character","variant")
);

-- CreateIndex
CREATE INDEX "TycoonUnit_userId_idx" ON "TycoonUnit"("userId");

-- AddForeignKey
ALTER TABLE "TycoonPlayer" ADD CONSTRAINT "TycoonPlayer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TycoonUnit" ADD CONSTRAINT "TycoonUnit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "TycoonPlayer"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TycoonDiscovery" ADD CONSTRAINT "TycoonDiscovery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "TycoonPlayer"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

