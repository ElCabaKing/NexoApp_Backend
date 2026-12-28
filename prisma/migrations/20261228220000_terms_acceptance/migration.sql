-- Which version of the terms each person accepted, and when.
-- Null for the admin, who is created from the environment.
ALTER TABLE "User" ADD COLUMN "termsVersion" TEXT;
ALTER TABLE "User" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3);
