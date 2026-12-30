-- Comissao de quem separa (JON-290). Percentual sobre o cupom, sem frete.
-- Cada mudanca de percentual e uma linha nova: a venda antiga mantem o da epoca.
CREATE TABLE "picker_commission_rates" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'tenant_default',
    "storeId" TEXT NOT NULL DEFAULT 'store_default',
    -- Vazio = vale para todos.
    "personId" TEXT,
    "percent" DECIMAL(5,2) NOT NULL,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "picker_commission_rates_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "picker_commission_rates_personId_since_idx" ON "picker_commission_rates"("personId", "since");

CREATE TABLE "picker_commission_settings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'tenant_default',
    "storeId" TEXT NOT NULL DEFAULT 'store_default',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    -- 01/01/2027 00:00 em Brasilia.
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT '2027-01-01 03:00:00',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "picker_commission_settings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "picker_commission_settings_tenantId_storeId_key" ON "picker_commission_settings"("tenantId", "storeId");

-- Ultimo percentual que o ERP confirmou para o vendedor (nasce com 0 la).
ALTER TABLE "picker_people" ADD COLUMN "erpPercent" DECIMAL(5,2) NOT NULL DEFAULT 0;
