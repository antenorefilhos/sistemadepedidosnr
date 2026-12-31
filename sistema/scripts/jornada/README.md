# Jornada completa em cópia isolada

Testa compra, separação, caixa, entrega, retirada, troca e cancelamento contra a API nova, antes de publicar. Roda na VPS em contêineres `e2e-*`, numa rede sem internet, com banco próprio (estrutura da produção, catálogo e configurações; **nenhum cliente nem pedido**) e um ERP de mentira (`erp.js`). Senhas e chaves daqui são só do teste.

1. Compilar a API para uma pasta `dist-api`: `npx tsc -p tsconfig.json --noEmit false --incremental false --outDir <pasta>/dist-api` (sem `--incremental false`, o `tsc` pode não gerar os `.js`).
2. Pôr esta pasta ao lado com o nome `e2e`, empacotar as duas em `/root/e2e-1380.tgz` na VPS e rodar `subir.sh`.
3. Abrir a loja de teste o dia todo (`brand_config.businessHours`), reiniciar `e2e-api` e rodar `rodar.sh`. Para repetir, reinicie `e2e-redis` e `e2e-api` (limite de cadastros).
4. Apagar: `docker rm -f e2e-api e2e-erp e2e-redis e2e-db`, `docker network rm e2e-net`, `/root/e2e-1380*`.

Última execução: 30/12/2026, 42 de 42.
