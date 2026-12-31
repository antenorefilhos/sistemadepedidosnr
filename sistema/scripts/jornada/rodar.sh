cd /root/e2e-1380; IMG=$(docker inspect -f "{{.Image}}" antenor_api)
timeout 110 docker run --rm --name e2e-teste --network e2e-net --env-file env -v $PWD/e2e/jornada.js:/app/jornada.js:ro -w /app --entrypoint node $IMG jornada.js 2>&1 | tail -70
