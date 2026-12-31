-- A comissao so vale enquanto a chave esteve ligada (Jonathan, 30/12/2026).
-- Cada vez que liga abre um periodo; desligar fecha. A tabela de configuracao
-- nasceu horas antes, com inicio fixo em 01/01, e nunca teve linha.
CREATE TABLE "picker_commission_periods" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'tenant_default',
    "storeId" TEXT NOT NULL DEFAULT 'store_default',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    CONSTRAINT "picker_commission_periods_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "picker_commission_periods_tenantId_storeId_startedAt_idx" ON "picker_commission_periods"("tenantId", "storeId", "startedAt");
DROP TABLE "picker_commission_settings";
