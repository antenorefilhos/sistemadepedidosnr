-- Entrar com codigo de 6 numeros por e-mail (26/12/2026). Uma linha por envio:
-- vale a mais recente, e a contagem da ultima hora limita envios por conta.
CREATE TABLE "customer_login_codes" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_login_codes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "customer_login_codes_customerId_createdAt_idx" ON "customer_login_codes"("customerId", "createdAt");
ALTER TABLE "customer_login_codes" ADD CONSTRAINT "customer_login_codes_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
