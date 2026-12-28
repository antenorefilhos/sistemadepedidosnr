-- Ajuste da separacao (peso, corte, troca) chegou ao ERP? (28/12/2026, DAV 102284)
-- PENDING = ainda nao; SENT = chegou; TOO_LATE = o cupom saiu antes. Nulo = pedido
-- que nao passou pelo caixa depois desta data.
ALTER TABLE "orders" ADD COLUMN "erpItemsSync" TEXT;
ALTER TABLE "orders" ADD COLUMN "erpItemsSyncTries" INTEGER NOT NULL DEFAULT 0;
