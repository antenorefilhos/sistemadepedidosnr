set -e; umask 077; mkdir -p /root/e2e-1380; cd /root/e2e-1380; tar -xzf ../e2e-1380.tgz; chmod -R a+rX dist-api e2e; chmod 711 /root/e2e-1380 
docker network create --internal e2e-net >/dev/null
docker run -d --name e2e-db --network e2e-net -e POSTGRES_PASSWORD=teste -e POSTGRES_DB=loja_teste postgres:15-alpine >/dev/null
docker run -d --name e2e-redis --network e2e-net redis:7-alpine >/dev/null
IMG=$(docker inspect -f "{{.Image}}" antenor_api)
docker run -d --name e2e-erp --network e2e-net -v $PWD/e2e:/t:ro --entrypoint node $IMG /t/erp.js >/dev/null
for i in $(seq 1 30); do docker exec e2e-db psql -U postgres -d loja_teste -c 'select 1' >/dev/null 2>&1 && break; sleep 1; done; sleep 2
docker exec antenor_db pg_dump -U postgres -s antenor_db | docker exec -i e2e-db psql -q -U postgres loja_teste >/dev/null
T=""; for t in tenants stores brand_config brands products product_masters delivery_points delivery_zones roles permissions role_permissions integration_module_configs picker_people _prisma_migrations stock_positions; do T="$T -t $t"; done
docker exec antenor_db pg_dump -U postgres -a --disable-triggers $T antenor_db | docker exec -i e2e-db psql -q -U postgres loja_teste 2>&1 | grep -i error | head -5 || true
docker exec e2e-db psql -U postgres -d loja_teste -Atc "select count(*) from customers" -c "select count(*) from products"
cat > env <<X
DATABASE_URL=postgresql://postgres:teste@e2e-db:5432/loja_teste?schema=public
REDIS_URL=redis://e2e-redis:6379
NODE_ENV=production
CORS_ORIGIN=http://localhost
JWT_SECRET=somente-teste-isolado-0123456789abcdef0123456789
TZ=America/Sao_Paulo
PORT=3001
SOLIDCOM_API_URL=http://e2e-erp:9000
SOLIDCOM_BALCAO_CPF=00000000000
SOLIDCOM_CNPJ=00000000000000
SOLIDCOM_CODECOM=1
ANTENOR_API_URL=http://e2e-erp:9000
ANTENOR_API_KEY=teste
ANTENOR_API_LOJA=1
ANTENOR_API_WEBHOOK_SECRET=segredo-teste
INTEGRATION_ANTENORAPI_ENABLED=true
ALLOW_DEFAULT_TENANT_CONTEXT=true
ALLOW_GUEST_CHECKOUT=true
PDV_CANCELLATION_CRON_ENABLED=true
PDV_CANCELLATION_CRON=*/10 * * * * *
X
docker run -d --name e2e-api --cpus 1 --network e2e-net --env-file env -v $PWD/dist-api:/app/dist:ro -w /app --entrypoint node $IMG dist/main.js >/dev/null
for i in $(seq 1 30); do docker exec e2e-api wget -qO- http://127.0.0.1:3001/products?limit=1 >/dev/null 2>&1 && break; sleep 1; done
docker logs e2e-api 2>&1 | grep -iE "error|cannot" | tail -5 | cut -c1-400
