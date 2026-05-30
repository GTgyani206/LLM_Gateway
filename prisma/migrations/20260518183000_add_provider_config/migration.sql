-- AlterTable
ALTER TABLE "ApiKey" ADD COLUMN "providerConfigId" TEXT;

-- CreateTable
CREATE TABLE "ProviderConfig" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "authStrategy" JSONB NOT NULL,
    "rateLimitCodes" INTEGER[] NOT NULL DEFAULT ARRAY[429]::INTEGER[],
    "exhaustedCodes" INTEGER[] NOT NULL DEFAULT ARRAY[402]::INTEGER[],
    "invalidKeyCodes" INTEGER[] NOT NULL DEFAULT ARRAY[401,403]::INTEGER[],
    "healthCheckPath" TEXT,
    "keyPattern" TEXT,
    "isBuiltIn" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProviderConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProviderConfig_tenantId_slug_key" ON "ProviderConfig"("tenantId", "slug");

-- CreateIndex
CREATE INDEX "ProviderConfig_tenantId_isActive_idx" ON "ProviderConfig"("tenantId", "isActive");

-- CreateIndex
CREATE INDEX "ProviderConfig_isBuiltIn_isActive_idx" ON "ProviderConfig"("isBuiltIn", "isActive");

-- AddForeignKey
ALTER TABLE "ProviderConfig" ADD CONSTRAINT "ProviderConfig_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_providerConfigId_fkey" FOREIGN KEY ("providerConfigId") REFERENCES "ProviderConfig"("id") ON DELETE SET NULL ON UPDATE CASCADE;
