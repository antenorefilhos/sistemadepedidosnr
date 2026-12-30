-- Quem separou o pedido (30/12/2026). A equipe usa uma conta so no app de
-- separacao; os nomes sao cadastrados no admin e escolhidos ao iniciar.
CREATE TABLE "picker_people" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'tenant_default',
    "storeId" TEXT NOT NULL DEFAULT 'store_default',
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "picker_people_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "picker_people_tenantId_storeId_name_key" ON "picker_people"("tenantId", "storeId", "name");

-- O nome fica copiado na tarefa: apagar ou renomear a pessoa nao muda o pedido antigo.
ALTER TABLE "picking_tasks" ADD COLUMN "pickerPersonId" TEXT;
ALTER TABLE "picking_tasks" ADD COLUMN "pickerName" TEXT;
