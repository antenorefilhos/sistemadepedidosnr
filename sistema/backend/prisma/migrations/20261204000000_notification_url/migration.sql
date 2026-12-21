-- Destino do clique no sininho da loja (04/12/2026): o mesmo endereco que o push
-- abre (produto, banner, encarte). Avisos antigos ficam nulos e o backend
-- resolve o produto na leitura.
ALTER TABLE "notifications" ADD COLUMN "url" TEXT;
