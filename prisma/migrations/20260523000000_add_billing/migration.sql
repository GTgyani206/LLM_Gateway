-- Rename plan enum values while preserving existing tenant rows.
CREATE TYPE "Plan_new" AS ENUM ('HOBBY', 'BUILDER', 'SCALE', 'ENTERPRISE');

ALTER TABLE "Tenant" ALTER COLUMN "plan" DROP DEFAULT;
ALTER TABLE "Tenant" ALTER COLUMN "plan" TYPE "Plan_new" USING (
  CASE "plan"::text
    WHEN 'FREE' THEN 'HOBBY'
    WHEN 'PRO' THEN 'BUILDER'
    WHEN 'TEAM' THEN 'SCALE'
    ELSE 'HOBBY'
  END
)::"Plan_new";

ALTER TYPE "Plan" RENAME TO "Plan_old";
ALTER TYPE "Plan_new" RENAME TO "Plan";
DROP TYPE "Plan_old";

ALTER TABLE "Tenant" ALTER COLUMN "plan" SET DEFAULT 'HOBBY';

ALTER TABLE "Tenant"
  ADD COLUMN "dodoCustomerId" TEXT,
  ADD COLUMN "dodoSubscriptionId" TEXT,
  ADD COLUMN "subscriptionStatus" TEXT,
  ADD COLUMN "currentPeriodEnd" TIMESTAMP(3),
  ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "gracePeriodEnd" TIMESTAMP(3);

CREATE TABLE "BillingEvent" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "eventType" TEXT NOT NULL,
  "dodoEventId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "BillingEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Tenant_dodoCustomerId_key" ON "Tenant"("dodoCustomerId");
CREATE UNIQUE INDEX "Tenant_dodoSubscriptionId_key" ON "Tenant"("dodoSubscriptionId");
CREATE UNIQUE INDEX "BillingEvent_dodoEventId_key" ON "BillingEvent"("dodoEventId");
CREATE INDEX "BillingEvent_tenantId_processedAt_idx" ON "BillingEvent"("tenantId", "processedAt");
CREATE INDEX "BillingEvent_dodoEventId_idx" ON "BillingEvent"("dodoEventId");

ALTER TABLE "BillingEvent"
  ADD CONSTRAINT "BillingEvent_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
