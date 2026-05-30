ALTER TABLE "Tenant" ADD COLUMN "supabaseUserId" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "authProvider" TEXT NOT NULL DEFAULT 'email';
ALTER TABLE "Tenant" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ALTER COLUMN "passwordHash" DROP NOT NULL;

CREATE UNIQUE INDEX "Tenant_supabaseUserId_key" ON "Tenant"("supabaseUserId");
CREATE INDEX "Tenant_authProvider_idx" ON "Tenant"("authProvider");
