-- Entrar com Google (24/12/2026): `sub` da conta Google, estavel mesmo quando o
-- e-mail dela muda. Nulo = conta sem Google ligado.
ALTER TABLE "customers" ADD COLUMN "googleId" TEXT;
CREATE UNIQUE INDEX "customers_googleId_key" ON "customers"("googleId");
