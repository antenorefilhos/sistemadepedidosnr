# Antenor & Filhos — contexto do projeto

E-commerce de supermercado. Backend NestJS + Prisma/PostgreSQL, frontends React/Vite,
tudo orquestrado por Docker Compose sob `sistema/`.

## Apps

| App | Pasta | Container | Porta host |
|---|---|---|---|
| API | `sistema/backend` | `antenor_api` | 3001 |
| Storefront (cliente) | `sistema/frontend` | `antenor_storefront` | 3000 |
| Admin | `sistema/admin` | `antenor_admin` | 3002 |
| Separação | `sistema/picking-app` | `antenor_picking` | ver `docker ps` |
| Entrega | `sistema/delivery-app` | `antenor_delivery` | ver `docker ps` |

As portas de picking/delivery já variaram entre reinícios — confirme com `docker ps`.

Toda alteração de código exige rebuild: `docker compose up -d --build <serviço>`.

`Notificador/` (raiz do projeto, fora de `sistema/` de propósito) é um app
Electron cliente pra Windows — roda na máquina local do separador, sem
Dockerfile, sem build/deploy na VPS, só consome `https://api.antenorefilhos.com.br`
via HTTPS com uma conta `role=picker`. Ver `Notificador/README.md`.
Versão atual, onde está instalado e histórico: vault, `features/notificador.md`.
**Todo rebuild, ou mudança no servidor que altere o que ele mostra, atualiza essa
nota na mesma entrega** (pedido do Jonathan, 30/12/2026).

## Regras de trabalho

- **Correção de bug vale nas duas versões.** Mobile e desktop, sempre — mobile é
  prioridade, o cliente chega por WhatsApp e Facebook Ads.
- **Respostas curtas.** "Ta feito" / "não fiz". Sem relatório longo salvo se pedido.
- **Zero segredos no repo.** Nada de credencial, token, CPF ou CNPJ commitado.
- Migrations do Prisma: escreva o SQL à mão e rode `prisma migrate deploy`.
  `migrate dev` é interativo e trava neste ambiente.
- **Dúvida ou lacuna de contexto → pesquisar antes de perguntar ou agir.**
  Se a sessão não lembra se algo já foi feito, decidido ou explicado, a ordem
  é sempre: (1) `git log --oneline`/`git log -p -- <arquivo>` no repo real,
  (2) grep por `JON-XX` no código (convenção deste projeto: todo achado da
  Auditoria 360 vira comentário `JON-XX (Auditoria 360, ...)` no ponto exato
  da correção — é a fonte de verdade sobre o que já foi corrigido), (3)
  `CLAUDE.md`/`AGENTS.md`/`docs/`, (4) o vault Obsidian
  (`E:\_Biblioteca\Notas Obsidian\Antenor e Filhos\` — `versionamento.md`,
  `walkthrough.md`, `logs/`). Só depois disso, se a lacuna persistir,
  pergunta ao Jonathan — e nunca sobre algo que o histórico já responde.
  **Why:** re-perguntar o que já foi respondido, ou "corrigir" o que já foi
  corrigido, gera retrabalho e força o usuário a repetir explicação (já
  aconteceu mais de uma vez). Isso vale tanto para "isso já foi feito?"
  quanto para "por que essa decisão?" — o commit/comentário quase sempre
  já tem a resposta, com data e contexto.

## Novidades do admin: sobe a versão a cada entrega

O botão "v1.x · Novidades" do painel lê a versão do `admin/package.json`, e a lista vem do `ADMIN_CHANGELOG` (`admin/src/components/ChangelogModal.tsx`), escrita à mão e em linguagem de loja. Ficou parada em 1.11.0 de 22/09 a 08/10/2026, com 172 commits sem registro, porque ninguém tinha essa tarefa. **Toda entrega que muda o que a loja ou a equipe vê ganha uma linha ali, e a versão sobe no mesmo commit.** O teste `ChangelogModal.test.ts` falha se a versão do `package.json` não for a da novidade mais recente.

## Admin: modo escuro por variáveis CSS (13/11/2026)

O admin tem tema Automático / Claro / Escuro (botão de sol, lua ou tela no cabeçalho, `src/components/ThemeToggle.tsx`; lógica em `src/lib/theme.ts`, preferência no `localStorage` em `antenor-admin-theme`, classe `dark` no `<html>`, script no `index.html` evita o flash branco). Para não reescrever as ~1.900 classes de cor fixas, o `tailwind.config.js` redefine as escalas `gray`, `slate`, `rose`, `amber`, `emerald`, `red` e `blue` como variáveis CSS (`--c-<cor>-<tom>`) que valem exatamente o padrão do Tailwind no claro (conferido: o CSS gerado no claro é idêntico ao anterior) e trocam em `.dark`. Regras que evitam texto ilegível: **fundo forte (tons 400+) não inverte** (leva texto branco por cima; exceção: `bg-gray-700/800/900` viram cinza-azulado médio, senão somem na superfície, e o interruptor LIGADO `[role="switch"].bg-gray-900` fica claro por regra em `index.css`), `text-gray-300` e `text-white` não invertem, `bg-white` vira a superfície escura e `border/ring/divide-black` (linha fina com 5-10% de opacidade) viram branco.

Ao mexer em cor no admin: use as classes da paleta (`text-gray-500`, `bg-rose-50`...) e o tema escuro vem junto. **Cor escrita em hex** (`text-[#5d082a]`, `style={{ background: '#...' }}`) **não** passa pela paleta: use `rgb(var(--c-gray-100))` / `rgb(var(--chart-accent))` ou uma regra `.dark` em `index.css` (já existem para o vinho em texto, bordas e fundos claros da marca). Logo em cartão claro: `ThemedLogo` (vinho no claro, branco no escuro). **O padrão (`DEFAULT_PREFERENCE` em `theme.ts` e a mesma regra no script do `index.html`) é `auto`** (acompanha o aparelho) desde 14/11/2026, quando o Jonathan testou o escuro e liberou; quem já escolheu Claro ou Escuro no botão mantém a escolha. Conferido em 13/11: login, visão geral e pedidos, e contraste (WCAG) das combinações da paleta no escuro.

## Meta Pixel + API de Conversões: o Purchase sai pelos dois lados (15/11/2026)

O pixel `2308084703100170` (`frontend/index.html`) recebeu 2 Purchase para 4 pedidos reais. Agora o Purchase sai do navegador (`trackPurchase`, `utils/analytics.ts`) **e** do servidor (`MetaConversionsService`, chamado no fim do `CheckoutService.confirmSession`, sem await, e nunca derruba nem atrasa o pedido). Os dois mandam o mesmo `event_name` e o mesmo `event_id` = **id do pedido** (não o DAV: ele só existe depois que o ERP responde); é isso que faz a Meta deduplicar (janela de 48 h). **Mude navegador e servidor juntos.** `content_ids` usa o id interno do produto, igual ViewContent/AddToCart; item pesável entra com `quantity` 1 e `item_price` = valor da linha (a Meta quer quantidade inteira). O navegador manda `_fbp`, `_fbc` e a URL no corpo do `/confirm`; IP e user agent o servidor lê da requisição; e-mail, telefone, nome e id do cliente vão em SHA-256 normalizado.

O valor é o `order.total` **da criação**, não o ajustado na separação. Em 60 pedidos desde 03/10, 41 tiveram ajuste (média de 10% por pedido), mas o total final ficou só 3,7% acima do aprovado. A Meta não atualiza evento: repetir o `event_id` é descartado como duplicado e um `event_id` novo conta a venda duas vezes, então não se manda o valor final.

Variáveis (todas opcionais; sem token o envio é no-op): `META_CAPI_ACCESS_TOKEN` (**credencial, só na VPS**, em `sistema/.env` e `.env.production` — o compose de produção lê o primeiro), `META_PIXEL_ID` (padrão = o pixel do index.html), `META_CAPI_TEST_EVENT_CODE` (só durante o teste: com ele a Meta mostra o evento na aba "Testar eventos" e **não** o usa em anúncio, então remova depois), `META_GRAPH_VERSION` (v25.0). O Logger do Nest é mudo em produção; os avisos saem pelo winston: `meta_capi_desligada` (token vazio), `meta_capi_recusada` (a Meta respondeu erro; traz código e mensagem), `meta_capi_falhou` (rede/tempo), `meta_capi_enviada` (ok, com `fbtrace_id`). A política de privacidade cita o envio pelo servidor com hash; se mudar o que se manda, atualize lá.

## Roadmap

Plano de lançamento e pendências em [docs/roadmap.md](docs/roadmap.md).

## Integração Solidcom (ERP)

Ver [docs/solidcom-api.md](docs/solidcom-api.md) — tem armadilhas sérias
documentadas que custaram caro para descobrir. Leia antes de mexer no sync.

## Armadilha: `PostPedido` estoura com campo string nulo (obs e endereço)

`GravaPedido` do Solidcom (`Dorsal/Pedido.cs`) chama `.Length` em campos de
texto **sem checar nulo** — linha 111 no `obs` do pedido, linha 148 nos campos
de `cliente.endereco`. Mandar `obs: null` ou omitir `cliente.endereco` derruba
o endpoint com `400 "Object reference not set to an instance of an object"`,
que é `NullReferenceException` vazando, não erro de validação.

Isso travou **todo pedido** de 17/08 a 18/08/2026. Os pedidos atingidos eram
todos de teste da equipe (a loja testa o sistema todo dia conforme o
desenvolvimento avança), mas qualquer pedido real na janela teria falhado
igual.
Não é erro de payload inválido: o payload passa na validação deles e quebra
dentro da lógica de negócio. Por isso nenhum campo do nosso lado "faltava" no
sentido do schema — o swagger deles marca os dois como opcionais.

Regra: `mapToSolidcomPedido` **sempre** manda `obs` e `cliente.endereco`
preenchidos. String vazia é aceita; `null` não. Não confie no schema/swagger
deles pra decidir o que é opcional.

Como diagnosticar erro de integração com eles de novo: o log da aplicação
deles (log4net, `\\10.13.0.2\c\CONEXAODORSALNovaReal\Log\`) registra o JSON
recebido **e o stack trace com número de linha**. É a fonte de verdade — nossa
camada de integração só guarda `error.message` e perde o corpo da resposta.
Atenção: metadado de tamanho de arquivo via SMB vem desatualizado (mostra 0
byte em log de 1,8 GB) — leia o conteúdo, não confie no `Length`.

### Em aberto: o código do PDV depende do retorno da Solidcom

O separador precisa de um número pra puxar o pedido no PDV (o id interno é
UUID, tem letra, o PDV recusa). Hoje mostramos o **DAV**, que vem na resposta
do `PostPedido` e é gravado em `orders.erpDav`.

Isso cria uma dependência do retorno deles: pedido que não sincronizou fica
"sem DAV" no app de separação. Na prática o pedido também não existe no PDV
nesse caso, então o aviso reflete a realidade — mas o fallback atual é ruim:
cai no id interno, que não serve pra digitar em lugar nenhum.

**Alternativa não testada**, se o DAV se mostrar insuficiente: usar o nosso
`numero` (`toExternalOrderNumber`, o hash int32) como código exibido. Ele é
o `cdEcomPedido` do lado deles, aparece no CRM como "Código eCommerce", é
numérico e existe desde a criação do pedido — sem depender de resposta.
Falta confirmar no PDV se a tecla "venda automática" aceita esse código; o
suporte disse que dá pra puxar por "venda automática" ou por DAV, mas não
testamos qual número a primeira espera. Se aceitar, o DAV vira conveniência
(6 dígitos, mais curto), não requisito.

Decisão de 19/08/2026: seguir com o DAV até testar no PDV real.

### Pendência conhecida: cancelamento não funciona

`PutCancelamentoPedido` recebe `cdPedido` como **int32**, mas
`toExternalOrderNumber()` gera número de 12 dígitos (fatia do UUID do pedido),
que estoura o limite. Ou seja, `syncCancelledOrder` nunca consegue cancelar
pedido nenhum lá — dá `400 "The value 'X' is not valid"`. Precisa passar a
gerar `numero` que caiba em int32 (< 2.147.483.647), sem colidir com número já
usado (eles rejeitam duplicado).

## Domínio e acessos

E-mail correto é `@antenorefilhos.com.br`. `@antenor.com.br` **não existe** —
se aparecer em algum lugar, é erro.

Contas de equipe: `role='admin'` é master e ignora toda checagem. `role='staff'` é
governado por `moduleAccess` (quais apps) + permissões granulares, geridos na tela
Equipe do admin. Ver `ModuleAccessGuard` e `syncStaffPermissions()`.

## Armadilha: rate limit silencioso

`ThrottlerModule` tem múltiplos buckets nomeados. Rota **sem** decorator explícito
herda TODOS eles — ou seja, fica limitada ao mais apertado (20 req/min do bucket
`auth`), silenciosamente. Foi o que quebrou o upload em massa de fotos, e depois
se confirmou em 31 dos 36 controllers do backend (dashboard, equipe, picking,
delivery, a integração com o ERP inteira).

Corrigido para todos os controllers existentes: use
`@RelaxedThrottle()` (`common/decorators/relaxed-throttle.decorator.ts`) em
**todo controller novo** que não seja de auth/checkout/webhook — cai no bucket
`default` (600/min). Se uma rota específica precisa ficar sob `auth`,
`checkout` ou `webhook` de propósito, use `@Throttle({ nome: {...} })` nela
(não junto com `@RelaxedThrottle()` na mesma classe sem checar: skip de
classe vence sobre override de rota — ver `orders.controller.ts` para o
padrão de classe mista).

## Checkout: o preco e recalculado, e agora comparado antes de cobrar

`PricingService.quote()` roda **tres vezes** num unico checkout:

1. `CheckoutService.buildQuote()` — o total que o cliente ve na tela
2. `CheckoutService.confirmSession()` — de novo, ao confirmar
3. `OrdersService.create()` — de novo, ao gravar o pedido

O total exibido nao era passado adiante; o pedido usava o valor recalculado no
passo 3 sem comparar com o que o cliente viu. Corrigido: `confirmSession()` le
`session.priceSnapshot` **antes** de rodar `buildQuote()` de novo (que sobrescreve
esse snapshot), compara com o total recalculado e bloqueia com 400 se a diferenca
passar de 1 centavo — registra evento `PRICE_DIVERGED` (com os dois valores) em vez
de cobrar calado. Cobre promocao expirando ou sync do ERP sobrescrevendo
`promotionalPrice` no meio do checkout.

`buildQuote` tambem chama o pricing duas vezes de proposito quando o frete gratis
muda a taxa: o subtotal define o frete e o frete entra no total.

## Armadilha: senha do Postgres com caractere especial quebra a DATABASE_URL do compose

A senha oficial do Postgres (a mesma usada em `ADMIN_PASSWORD`, ver
`sistema/.env`) tem `@` e `*`. O `docker-compose.yml` monta a `DATABASE_URL` do
serviço `api` interpolando a env var crua (`postgres:${POSTGRES_PASSWORD}@db:5432/...`)
— o `@` da senha quebra o parsing da connection string (o parser lê o primeiro
`@` como separador usuário/host) e a API fica com `Authentication failed
against database server`.

Corrigido com duas variáveis em `sistema/.env` (valores reais só ali, nunca
aqui — `.env` é `.gitignore`d):
- `POSTGRES_PASSWORD=...` — crua, usada só pra inicializar o Postgres
  (`POSTGRES_PASSWORD` do serviço `db`, não é URL).
- `POSTGRES_PASSWORD_URLENC=...` — a mesma senha com o `@` escapado (`%40`),
  usada em `DATABASE_URL` do serviço `api` no `docker-compose.yml`.

Se trocar a senha do Postgres: atualiza as duas, url-encoda o `@` (e qualquer
outro caractere reservado de URL) na versão `_URLENC`, e roda
`ALTER USER postgres WITH PASSWORD '...'` dentro do container `antenor_db`
(mudar a env var não migra a senha de um volume já inicializado). O
`backend/.env` (usado pra rodar `prisma:seed`/scripts direto do host, fora do
Docker) já guarda a `DATABASE_URL` com a senha url-encoded — mantém os dois em
sincronia.

**Armadilha irmã, achada em 18/09/2026:** o `ADMIN_PASSWORD` do
`.env.production` da VPS ficou desatualizado (não batia mais com o hash real
gravado em `admins.password` no banco) — `prisma:seed` só grava o hash na
hora que roda, então trocar a env var depois não muda a senha de um admin já
seedado, exatamente como a senha do Postgres acima. Segunda vez que isso
custa tempo (login admin via API retornando 401 com a senha "certa" do
arquivo). Corrigido: `.env.production` atualizado pro valor real (mesma
senha do Postgres — nunca vai aqui nem em nenhum arquivo do repo). **Antes
de desconfiar de senha errada, teste sem e com espaço/quebra de linha no
fim** — copiar/colar já grudou espaço nela pelo menos uma vez, e é o erro
mais provável, não a senha em si.

## Armadilha: quantidade fracionada no carrinho é "número de passos", não kg

`CartContext` guarda `quantity` de item pesável como **múltiplo do passo**
(ex.: `quantity=1` com `fractionStep=0.8` significa 0,8kg), usado só pra
exibição (`formatProductQuantity` faz `quantity * step`). O backend do
carrinho (`cart.service.ts` → `validateProductQuantity`) espera a
**quantidade real em kg**, não o número de passos — quem manda o valor errado
recebe "Quantidade do produto X deve respeitar o passo Y" mesmo com peso
correto. `Checkout.tsx` corrigido pra multiplicar por `getProductStep()`
antes de enviar ao criar o item no carrinho backend.

## Configuracao: identificador de integracao vai pro ambiente, sem default

Ate 28/08/2026 o CNPJ da loja, o CPF de balcao e o endereco do ERP tinham valor
hardcoded como fallback no fonte (`solidcom-erp.service.ts`,
`order-orchestration.service.ts`, `health.controller.ts`,
`integrations.service.ts`). Alem de violar a regra de zero segredos no repo — o
CPF e dado pessoal, nao identificador publico —, o efeito pratico era pior: como
o `docker-compose.yml` nao repassava nenhuma dessas variaveis, **o fallback era
a configuracao real de producao**, e mexer no `.env` nao tinha efeito nenhum.

Agora vem de `requireEnv()` (`common/require-env.ts`), **sem default**: faltando
a variavel, a API estoura no boot em vez de sincronizar contra o ERP errado
calada. E deliberado — a familia de bug mais cara desta base e configuracao que
parece existir e nao existe.

**Regra de bolso:** identificador que autentica ou enderecca uma integracao vai
pro ambiente e e obrigatorio. Dado que o site ja publica (CNPJ e razao social do
rodape, em `brand.service.ts`) fica no codigo — publicar o que a loja ja mostra
nao vaza nada, e exigir env ali derrubaria o storefront por constante de vitrine.

Antes de dar por configurada qualquer variavel nova, rode
`node sistema/scripts/check-env.js`: ele compara `.env.example`, `.env` e
`docker-compose.yml`, e sai com codigo 1 na divergencia. Sem `env_file` no
servico `api`, **so o que esta listado em `environment:` chega no container** —
documentar no `.env.example` e preencher o `.env` nao basta.

## Armadilha: a VPS usa `docker-compose.prod.yml`, nao o `docker-compose.yml`

Achada em 30/09/2026: os encartes do ERP de 23 a 29/09 ("Encarte Semana",
"Final de Semana", "Segunda da Carne", "Terca Hortifruti") nunca chegaram ao
site. O sync (`PromotionsScheduler`) so liga com
`PROMOTIONS_SYNC_CRON_ENABLED=true`, e o conserto de 28/08 repassou a variavel
no `docker-compose.yml` -- que e o de **desenvolvimento**. Producao sobe com
`docker-compose.prod.yml`, que nunca recebeu a linha. Efeito em cascata: sem
encarte nao ha `promotionalPrice`, a vitrine "Ofertas" e a pagina
`/promocoes` ficavam vazias enquanto o banner e a tarja anunciavam oferta.

Regra: variavel nova que a producao precisa entra no
`docker-compose.prod.yml` (e no `.env.production.example`). Para conferir
o que chegou de fato: `docker exec antenor_api printenv NOME`.

## Armadilha: `migrate deploy` nao detecta schema fora de sincronia

`prisma migrate deploy` compara **quais migrations ja foram aplicadas**, nunca o
`schema.prisma` com o banco. Model editado sem migration correspondente passa
batido em todo deploy, e o log diz "All migrations have been successfully
applied" — verdadeiro e irrelevante.

Foi assim que `drivers.adminId` ficou meses ausente em producao (achado em
28/08/2026). O campo esta no schema desde sempre e o banco nunca teve a coluna.
Efeito: o **app do entregador estava 100% quebrado** — todo endpoint `/driver`
passa por `findDriverByAdmin`, que consulta `where: { adminId }`, e o Prisma
estourava em runtime logo apos o login com "The column `drivers.adminId` does
not exist in the current database". Nao era 404 tratavel, era erro cru.

Havia um segundo efeito, pior por ser mudo: `ensureDriverProfile`
(`auth.service.ts`) faz `upsert` na mesma coluna pra vincular perfil de
motorista a quem recebe o modulo `delivery`. Ele tambem quebrava — por isso
existia conta de motorista com o modulo certo e **zero** linhas em `drivers`.

Antes de investigar "bug" em app que fala com o banco, rode:

```bash
node sistema/scripts/check-schema-drift.js --container antenor_api
```

Ele roda o `prisma migrate diff` e **filtra o ruido**: o diff cru sempre lista
~20 divergencias benignas (nomes de indice truncados pelo Prisma, `DEFAULT` que
o banco tem a mais), e e no meio delas que o problema real se esconde. Sai com
codigo 1 so quando ha divergencia funcional.

Quando achar divergencia, decida a direcao: se o **schema** esta certo, escreva
migration a mao; se o **banco** esta certo (ex.: indice criado a mao pra
desempenho), declare no schema. Em 28/08/2026 tinha das duas.

## Armadilha: e-mail nunca saiu em producao (Resend sem chave, e log mudo)

Descoberto em 28/08/2026 ao testar o alerta do monitor de produto sumido.
`RESEND_API_KEY` **nao existia no `.env` da VPS** — o `docker-compose.yml`
repassa a variavel certo (`RESEND_API_KEY: ${RESEND_API_KEY:-}`), mas o valor
nunca foi definido lá, entao o container sempre subiu com string vazia.
Causa raiz: o `.env.example`, que e a checklist de quem configura ambiente,
**nao tinha bloco RESEND nenhum**. Corrigido — o bloco esta la agora.

Efeito: `EmailService` era no-op em producao desde sempre. Atingia a
recuperacao de senha do **admin** (`auth.service.ts:39`) e a do **cliente**
(`auth.service.ts:76`) — as duas implementadas, testadas, e sem entregar nada.

Por que ninguem percebeu, tres camadas de silencio empilhadas:
1. Sem chave, `send()` retorna `false` e emite `logger.warn`.
2. Esse warn nao sai: `main.ts` cria a app com `logger: false`, entao **todo
   `Logger` do Nest e descartado em producao** (vale pro backend inteiro, nao
   so aqui — varios schedulers logam por ele e sao mudos na VPS). O unico que
   sai e o `winstonLogger` de `common/logger.ts`.
3. Quem chama ignora o `false`, e a tela de "esqueci minha senha" responde
   sucesso generico de proposito (anti-enumeracao de conta) — entao o usuario
   final tambem nao ve diferenca entre enviado e engolido.

Segunda parte da mesma armadilha: `RESEND_FROM_EMAIL` tambem estava vazia, e
o fallback e o `onboarding@resend.dev`, remetente de teste do Resend que **so
entrega para o e-mail dono da conta** — qualquer outro destinatario leva 403.
O dominio `antenorefilhos.com.br` ja estava verificado no Resend desde
12/08/2026; faltava so apontar o remetente pra ele. Resolvido em 28/08/2026:
`RESEND_FROM_EMAIL="Antenor & Filhos <nao-responda@antenorefilhos.com.br>"`.

Nao confunda os dois: dominio verificado nao basta, o `from` precisa usar esse
dominio. Com o `from` no remetente de teste, um dominio verificado nao serve
pra nada — foi o que fez a recuperacao de senha de cliente (destinatario
arbitrario) levar 403 mesmo com tudo "configurado".

Regra: antes de dar por pronta qualquer feature que dependa de servico externo,
confirme que a credencial existe **no ambiente que roda**, nao so no `.env`
local — e nao confie em log do Nest pra descobrir que nao existe.

## Recuperação de senha do storefront (cliente)

Existia só no admin (Resend). Implementado o mesmo fluxo pro cliente:
`POST /auth/customer/forgot-password` (bucket `auth`, sempre resposta
genérica) + `POST /auth/customer/reset-password`, telas
`ForgotPassword.tsx`/`ResetPassword.tsx`, rotas `/esqueci-minha-senha` e
`/redefinir-senha`. Conta criada via checkout convidado **não tem senha**
(`password: null`) — login falha até o cliente definir uma por aqui.

## Acesso SSH à VPS

Chave adicional `claude-code@antenor` (`~/.ssh/antenor_vps`) cadastrada em
17/08/2026 no painel Hostinger (VPS → Configurações → Chaves SSH) porque a
chave original documentada em `docs/nova-maquina.md` nunca foi de fato
copiada pro backup pré-formatação desta máquina. Se for reformatar de novo:
**faça o backup de `~/.ssh` de verdade desta vez** — ver `docs/nova-maquina.md`.

## Cloudflare na frente da VPS (JON-41, 17/09/2026)

`antenorefilhos.com.br` migrou de nameservers do Registro.br
(`ns1/ns2.dns-parking.com`) para o Cloudflare (`amalia`/`kevin.ns.cloudflare.com`).
O domínio é **compartilhado** com o site institucional (Vercel, apex e `www`)
e o e-mail (Hostinger, MX/SPF/DMARC/DKIM) — a zona inteira migrou junto,
não só os 5 subdomínios nossos.

**Armadilha: Cloudflare Free exige mover a zona inteira, nunca só um subdomínio.**
Antes de trocar o nameserver, replicar TODOS os registros existentes na zona
nova (o import automático do Cloudflare erra: perdeu `mercado`/`separação`/
`entrega`, que tinham sido criados via painel da Hostinger e não apareceram
no scan automático). Conferir manualmente contra `dig`/`nslookup` do estado
anterior antes de cortar.

**Registros que NÃO podem ficar com proxy (nuvem laranja) ligado**, porque
não são HTTP e o proxy do Cloudflare quebra o protocolo original:
- `ftp` (A) — FTP não passa pelo proxy HTTP.
- `autoconfig`, `autodiscover` (CNAME) — descoberta de config de e-mail por
  cliente (Outlook/Thunderbird), precisa resolver pro Hostinger de verdade.
- `hostingermail-a/b/c` (CNAME) — delegação de DKIM do Hostinger
  (`*.dkim.mail.hostinger.com`), tem que ficar "DNS only".
- MX e TXT nunca são proxeáveis de qualquer forma (Cloudflare nem oferece a
  opção pra esses tipos).

### Cloudflare Tunnel (`cloudflared`) — elimina o IP público da VPS

Serviço `cloudflared` no `docker-compose.prod.yml`, conectado outbound ao
Cloudflare (token em `CLOUDFLARE_TUNNEL_TOKEN`, `.env.production`, nunca no
repo). As 5 rotas (`mercado`/`admin`/`api`/`separacao`/`entrega`) apontam
pra `https://antenor_proxy:443` (o Caddy, por dentro da rede Docker) —
Cloudflare já resolve TLS/hostname na borda, o Caddy segue roteando por
`Host` exatamente como sempre fez.

**Armadilha: `cloudflared` reaproveita a mesma conexão TLS pro mesmo
destino (`antenor_proxy:443`) entre hostnames diferentes.** Só o primeiro
hostname a abrir a conexão manda o SNI certo; os outros que reaproveitam a
conexão mandam SNI desatualizado, e o Caddy recusa (`tls: internal error`,
corretamente — é proteção contra domain fronting). Sintoma: alguns
subdomínios funcionam (200) e outros dão 502 de forma consistente, sem
padrão óbvio até você notar que é sempre os MESMOS que falham.

**Correção obrigatória:** em cada rota do túnel (Cloudflare → Zero Trust →
Networks → Tunnels → `antenor-vps` → Published application routes → editar
cada uma → "Origin request and connection settings"), preencher **"TLS
Origin Server Name"** com o **próprio hostname daquela rota** (ex.: na rota
`api`, `api.antenorefilhos.com.br`). Isso força SNI correto por conexão,
mesmo com reuso. Sem isso, o comportamento é intermitente e engana — parece
"metade funciona, metade não" sem explicação aparente.

Outra armadilha do meio do caminho: o Type/URL da rota tem que ser
**HTTPS `antenor_proxy:443`**, não HTTP `antenor_proxy:80` — o Caddy tem
HTTPS automático ligado e redireciona qualquer requisição HTTP pra HTTPS,
criando loop infinito quando o túnel manda em HTTP puro (o cliente recebe
redirect, tenta de novo via HTTPS, o túnel manda HTTP de novo pro Caddy).

### Armadilha: Cloudflare cacheia resposta de erro (404/5xx) por trás do proxy

Achada em 17-18/09/2026 corrigindo fotos de banner quebradas: corrigi o
arquivo faltando no servidor, testei de novo e **continuava 404**. O
Cloudflare tinha cacheado a resposta de erro de quando o arquivo ainda não
existia (`cf-cache-status: HIT`), respeitando o `Cache-Control: max-age=...`
que o Caddy manda por padrão pra estático — Cloudflare cacheia por status
code, não só 200, a menos que a página de regras de cache diga o contrário.

**Regra:** depois de corrigir qualquer recurso servido atrás do proxy
Cloudflare (`api`/`mercado`/`admin`/etc.), sempre checar o header
`cf-cache-status` da resposta antes de dar o fix por confirmado — `HIT` numa
resposta que deveria ter mudado é sinal de cache velho, não de fix que não
pegou. Purge cirúrgico por URL, não "Purge Everything":

```bash
curl -X POST "https://api.cloudflare.com/client/v4/zones/<ZONE_ID>/purge_cache" \
  -H "Authorization: Bearer <API_TOKEN>" -H "Content-Type: application/json" \
  --data '{"files":["https://api.antenorefilhos.com.br/uploads/arquivo.webp"]}'
```

O token de API do Cloudflare para essa conta é **de conta** (`Account API
Token`), não de usuário — por isso `GET /user/tokens/verify` responde
"Invalid API Token" mesmo com o token correto; testar contra um endpoint
de zona (`GET /zones?name=...`) é o jeito certo de validar esse tipo de
token. `ZONE_ID` de `antenorefilhos.com.br`: `cc1a05ea312e1a08a16d57e17ede8345`
(não é segredo, é identificador público de zona). O token em si nunca vai
pra este arquivo nem pro repo — desde 18/09/2026 vive em
`CLOUDFLARE_API_TOKEN` no `.env.production` da VPS (não confunda com
`CLOUDFLARE_TUNNEL_TOKEN`, que é outra credencial, do túnel). **Cheque lá
antes de pedir de novo ao Jonathan** — já foi passado mais de uma vez.

### Regra de cache das fotos de produto (01/10/2026)

A zona tem **Browser Cache TTL = 4 h** (mínimo que o Cloudflare impõe ao
navegador por cima do `Cache-Control` da origem). Com isso, e com a origem
mandando 7 dias, quem já tinha visto uma foto continuava com a antiga depois da
troca no admin ("a foto volta"). Corrigido sem mexer na zona inteira: Cache
Rule `Fotos de produto` (ruleset `07d0b6fb3769413e93a159fbfa57690e`, fase
`http_request_cache_settings`) só para `mercado` + `/uploads/products/` e
`/thumbs/products/`, com `browser_ttl` e `edge_ttl` em `respect_origin`. Desde
12/11/2026 a regra vale também para o host `api` (admin, separação e entrega
carregam a foto por lá e o navegador guardava 4 h). A
origem manda `max-age=300` (navegador reconfere a cada 5 min, 304 com ETag) e
`s-maxage` longo para a borda, que o upload purga (`uploads.controller.ts`).
O header nasce na API (`app.module.ts`, `ServeStaticModule.setHeaders`), não no
nginx; os dois juntos mandavam dois `Cache-Control`. URLs das fotos em `?v=3`.

### Otimizações aplicadas na zona Cloudflare (17-18/09/2026)

Auditoria completa via API (`GET /zones/:id/settings/*`) pedida pelo
Jonathan ("controle total... veja se tem otimização necessária"), com uma
restrição explícita: **não pode prejudicar o e-mail corporativo**
(Hostinger, MX + DKIM). Aplicado:

- **Always Use HTTPS**: `off` → `on`.
- **Min TLS Version**: `1.0` → `1.2` (abaixo de 1.2 não é aceitável pra
  PCI/e-commerce, e todo browser relevante suporta 1.2 desde ~2015).
- **HSTS**: ligado, `max_age=180 dias`, `nosniff`. **De propósito, SEM
  `include_subdomains` e SEM `preload`** — os dois afetariam
  `autoconfig`/`autodiscover`/`hostingermail-*` (e qualquer subdomínio
  futuro) se algum dia forem abertos num browser, e `preload` é
  praticamente irreversível (fica hardcoded nos browsers). Como o MX não
  passa pelo proxy Cloudflare (nunca passou, ver DNS acima), o e-mail em si
  nunca dependeu dessas configs de qualquer forma — a cautela aqui é só
  pra não abrir precedente com subdomínio futuro.
- **Bot Fight Mode**: `off` → `on` (ativado manualmente pelo Jonathan — a
  API de conta não tem permissão pro endpoint `bot_management` PATCH,
  `10405 Method not allowed for this authentication scheme`; fica no
  dashboard do **domínio** — Security → Bots — não no dashboard da conta).
- **WAF gerenciado (Cloudflare Managed Free Ruleset)**: ativado em
  **modo log**, não bloqueio (`action: "execute"` com
  `overrides.action: "log"` sobre o ruleset `77454fe2d30c4220b5701f6fdfb893ba`,
  fase `http_request_firewall_managed`). Decisão deliberada: `api.*` recebe
  checkout/login com payload variado, e travar direto arrisca falso-positivo
  em pedido legítimo. **Próximo passo:** revisar o volume de match em
  Security → Events depois de alguns dias e decidir por trocar `log` por
  `block` (ou por regra a regra, via `overrides.rules[]` em vez do
  `overrides.action` geral).
  **Atualização 13/11/2026: AGORA EM `block`, testado com fluxo real.** Ligado
  pelo Jonathan de madrugada: o bloqueio já valia às 04:31 BRT (o teste de
  ataque das 04:31:56 foi barrado; o 04:55 que constava aqui estava errado).
  Houve um primeiro liga/desliga em que ele desfez antes de testar. Com o
  bloqueio ligado: 3 uploads de foto no admin
  (`POST /uploads/product/:ean` 201), 2 trocas de foto (`DELETE` 200), login e
  `POST /picker/orders/:id/start` no app da separação (200/201), impressões do
  CMS (201). Em Security → Events o único "Bloquear" é o meu teste de ataque
  de exemplo (regra "Log4j Headers", User-Agent `${jndi:ldap://127.0.0.1/a}`
  contra o nosso site): **nenhum falso positivo**. Para ler os eventos sem o
  painel renderizar: abrir a página no Chrome e ler o DOM (`[role=row]`);
  clicar na linha com eventos sintéticos (`pointerdown`/`mousedown`/`click`)
  abre o detalhe (regra, Ray ID, caminho); IDs de 32 hex saem como
  "[BLOCKED]" na ferramenta, use o nome da regra. A análise de 30 dias
  (1,15 M de requisições; 33,96 mil disparos, todos em log) mostrou só
  varredura de bot (exploit React CVE-2025-55182, `wp-config`), nenhum
  cliente. O Jonathan trocou com
  `tr -d '\r' < sistema/scripts/cloudflare-waf-managed.sh | ssh antenor-vps 'bash -s -- block'`
  (`status` consulta, `log` desfaz; o painel da Cloudflare dá 404 nessa regra,
  que foi criada por API, então é por esse script). Testado depois: ataque de
  exemplo (Log4Shell no User-Agent) → 403 "Sorry, you have been blocked";
  as 5 URLs e a API de produtos seguiram em 200; o webhook do Automatiza Posts
  (`posts.antenorefilhos.com.br`) segue respondendo o 403 do próprio app.
  Se um cliente legítimo reclamar de bloqueio, olhe Security → Events e
  desfaça com `log` antes de investigar.

Verificado depois de cada mudança: MX/DKIM intocados, `mercado`/`api`/`admin`
respondendo 200. Nenhuma mudança de DNS nessa leva, só configuração de
zona (SSL/TLS, security header, bots, WAF).

## Realidade do estoque

~82% do catálogo Solidcom tem estoque zero. Vitrine vazia geralmente é dado real,
não bug. O sync roda sozinho (`ERP_SYNC_INCREMENTAL_CRON`, de hora em hora — só
grava quando o ERP acusa mudança, silêncio no log não quer dizer que parou —
mais sync completo em `ERP_SYNC_CRON`, 4x ao dia desde 18/08/2026) — não é mais
manual, mas o dado do ERP ainda costuma vir errado, especialmente em item de
produção própria (padaria/açougue da loja): já vimos `stock` negativo
(ex.: -2897) sincronizado direto do Solidcom.

`syncOption` (`SEMPRE` / `NUNCA` / `ESTOQUE`, controlado no cadastro do produto
no Solidcom) é o jeito de contornar isso: `SEMPRE` marca o produto como
sempre vendável, ignorando o número de estoque. Isso já valia pra vitrine e
busca (`isStorefrontVisible` em `analytics.service.ts`, filtros equivalentes em
`products.service.ts`), mas até 17/08/2026 **não valia pro checkout** —
`CheckoutService.buildStockSnapshot()` e `InventoryService.reserveForCheckout()`
só olhavam o número de estoque sincronizado, então um produto `SEMPRE` com
estoque negativo no ERP passava na vitrine mas travava no fechamento do
pedido com "alguns itens ficaram indisponíveis". Corrigido: os dois agora
tratam `syncOption='SEMPRE'` como sempre disponível, igual à vitrine.

## Zona de entrega: `DeliveryZone` e o unico model (o segundo foi removido)

`DeliveryZone` (tabela `delivery_zones`, 34 linhas) e onde a zona real
("Chafariz", fee/freeAbove) vive — criada pela tela "Taxas de Entrega" do
admin, e o que `DeliveryService.calculate()` usa.

Existia um segundo model, `DeliveryArea` (`delivery_areas`), mais generico
(regra em JSON, prioridade) e projetado pra substituir o primeiro. Ganhou CRUD
completo no backend e **nunca ganhou tela no admin**: ficou com zero linhas em
producao a vida toda, enquanto `calculate()` consultava ele **antes** das zonas
de verdade em toda requisicao de frete.

Isso custou um bug real (18-19/08/2026): a correcao do antifraude de frete
gratis consultou `this.prisma.deliveryArea` em vez de `deliveryZone` — sintaxe
valida, compila, roda, e a query nunca acha nada porque a tabela esta vazia.
Nenhum erro, nenhum teste vermelho (o mock do spec usava o model errado
tambem) — so o comportamento fica sempre "zona nao encontrada".

Removido em 28/08/2026 (migration `20260828000000_drop_delivery_areas`): model,
rotas `admin/fulfillment/areas`, `findMatchingArea` e o aviso somente-leitura na
tela de zonas. `calculateLegacyZone` virou o proprio `calculate()`.

**O que sobrou de armadilha:** a coluna `orders."deliveryAreaId"` continua no
banco e, apesar do nome, guarda o id de uma **DeliveryZone** — o checkout grava
`quote.delivery.zoneId` ali (`checkout.service.ts`). Nunca houve FK. Nao da pra
renomear sem migrar dado e mexer no contrato do ERP (`order-contract.dto.ts`).

Licao geral: tela completa no backend sem nenhum consumidor no frontend nao e
codigo inofensivo esperando uso — e uma checagem morta na frente do caminho que
funciona, e o proximo dev vai escrever a query contra o model errado.

## Frete: quem decide e a tabela `delivery_points` (30/09/2026)

Ordem do calculo (`DeliveryService.calculate`): (1) GPS dentro de area
desenhada no mapa (`DeliveryZone` GEO_POLYGON); (2) CEP na **tabela de frete
por localidade** (`DeliveryPoint`, tela Taxas de Entrega > Tabela de frete);
(3) faixa de CEP de reserva (`DeliveryZone` CEP_RANGE).

Ate 30/09 o passo 2 era um JSON fixo no codigo (`delivery-rates-balcao.json`),
e as 32 zonas de CEP da tela duplicavam os mesmos CEPs -- entao **nenhuma taxa
da tela valia**. Em 24/09 foram digitadas 31 taxas novas que nunca chegaram
ao cliente. A migration `20260930030000_delivery_points` levou o JSON pra
tabela (uma linha por localidade e CEP, com a taxa cobrada) e guardou o
valor de 24/09 em `suggestedFee`, pro lojista aplicar ou descartar.

`orders."deliveryAreaId"` = `balcao:<code>` aponta pra `DeliveryPoint.code`
(o codigo da planilha; repetidos ganharam sufixo `-2`, `-3`, e Chafariz
manteve o 4207). `freeAbove` por localidade vence o global, igual a zona, e
vale nos dois lugares: `calculate` e `OrdersService.isFreeShippingEarnedByZone`.

## Armadilha: nem todo endpoint do Solidcom traz `tipoIntegracao`

`tipoIntegracao` (a coluna **"Internet"** no cadastro do produto no Solidcom,
com SEMPRE/NUNCA/ESTOQUE) é o que vira `syncOption` e decide se o produto
aparece na vitrine. **Só o `GetProdutos` manda esse campo.** O
`GetProdutosAlterados` (sync incremental, de hora em hora) e o
`GetProdutosEAN` (reconciliação por EAN) devolvem exatamente a mesma lista de
campos, *menos* esse.

Enquanto `resolveSyncOption` tratava ausente como `ESTOQUE` (o `return` final,
sem distinguir "não veio" de "veio inválido"), cada sync incremental
rebaixava o valor que o sync completo tinha gravado certo. Efeito: produto
marcado SEMPRE com estoque negativo — item de peso e produção própria, que
sempre carrega estoque negativo no ERP — **sumia da vitrine e da busca até o
próximo sync completo**, e voltava a sumir na hora seguinte. Achado em
28/08/2026 com o "LIMAO kg"; a auditoria mostrou 67 produtos divergentes, 22
ocultos indevidamente (banana, tomate, melancia, laranja, couve, músculo,
patinho, alcatra moída).

Corrigido em `87c2e44`: campo ausente vira `undefined` e o upsert só escreve
`syncOption` quando o ERP realmente opinou — produto novo nasce `ESTOQUE`,
produto existente preserva o valor. Regra geral: **antes de mapear um campo
do Solidcom, confirme em QUAL endpoint ele existe** — os três retornam
formatos parecidos e a diferença só aparece em produção.

Pra conferir se voltou a divergir:
`node scripts/audit-sync-option.js` (com `--aplicar` para corrigir).

Depois de corrigir, **reindexe a busca**: ela lê do MeiliSearch, não do banco
(`POST /products/admin/reindex-search`). Sem isso o produto reaparece na
navegação por categoria e continua sumido na busca — foi o que aconteceu no
diagnóstico.

## Armadilha: tela completa no admin sem nenhum consumidor no storefront

`DeliveryArea` (acima) não é caso isolado. O mesmo padrão já apareceu no slot
`category` dos banners: o admin tinha aba própria, CRUD, pré-visualização,
ordenação e validação — e **nenhum componente do storefront consumia**.
`useStoreBanners()` era chamado num único lugar (`Home.tsx`), que filtrava
`hero`/`intercalado`/`tarja`/`popup`. Cadastrar banner de categoria não fazia
absolutamente nada, sem erro nem aviso. Corrigido em 27/08/2026
(`Search.tsx` e `WinePage.tsx` passaram a consumir).

O que torna esse bug caro: os dois lados parecem prontos isoladamente. O admin
salva, a API responde 200, o dado entra no banco, o teste passa. Só falta o
elo, e nada no sistema reclama da falta dele.

**Antes de dar por pronta qualquer tela nova do admin**, confirme que existe
consumidor do outro lado — grep pelo campo/slot/model no storefront, não pelo
nome da feature:

```bash
grep -rn "slot === 'category'" sistema/frontend/src   # quem filtra o slot?
grep -rn "useStoreBanners\|deliveryArea" sistema/frontend/src sistema/backend/src
```

Se o grep só achar a definição do tipo e nenhum uso, a feature está morta —
independentemente de quantas telas do admin a alimentam.


### A mesma armadilha na direcao inversa: dado sem quem veja

A regra acima cobre "tela sem dado". O inverso aconteceu mais vezes: **campo
novo que ninguem mostra**. E mais dificil de perceber, porque nada esta
quebrado — o dado e gravado, a logica ate o respeita, e so uma PESSOA fica
sem a informacao.

Caso mais caro: `OrderItem.substitutionPolicy`. O cliente escolhe item a item
no carrinho, `picking.service` decide `requestSubstitution` a partir dele, e o
separador **nao via nada** — decidia no escuro sobre trocar ou nao produto que
faltou, sendo ele quem fala com o cliente. O dado ja chegava no app (o backend
usa `include`, o Prisma devolve todo escalar); faltava so a tela mostrar.
Achado por comparacao manual entre um pedido nosso e um feito pelo app da
Solidcom, nao por teste.

**Regra:** campo novo em modelo que humano usa exige responder *quem vai ver
isso* — ou justificar por que ninguem precisa. As duas respostas sao validas;
nao decidir e o problema.

Pra pegar o que ja passou:

```bash
node sistema/scripts/check-orphan-fields.js
```

Lista campo gravado no banco e nao lido por nenhum dos quatro apps. E lista de
**suspeitos, nao veredito**: campo interno legitimo (antifraude, snapshot,
token) aparece ali e deve ir pra `EXCECOES` **com o motivo escrito** — isencao
sem motivo vira lixo que ninguem revisa depois.

## Frete grátis: zona sobrepõe o global, sempre — dois lugares aplicam a regra

Regra de negócio (confirmada com o Jonathan em 19/08/2026): frete grátis
acontece (1) no primeiro pedido de um cadastro novo (liga/desliga no admin) ou
(2) quando o subtotal bate um valor mínimo — configurável globalmente
(`brand.freeShippingThreshold`, tela Marca) ou por zona
(`DeliveryZone.freeAbove`, tela Taxas de Entrega), **e a zona sempre vence o
global quando configurada**.

Essa precedência precisa ser respeitada em dois lugares independentes, e até
19/08/2026 só o backend (que decide o que cobrar) sabia disso:

- **Backend** (`OrdersService.isFreeShippingEarnedByZone`): valida o frete
  zero contra `DeliveryZone` antes do global, ao criar o pedido — é o que
  decide se cobra ou não.
- **Frontend** (`useFreeShipping`, `FreeShippingBar`, badge "Frete grátis
  incluído!" no `Checkout.tsx`): até 19/08/2026 usava só
  `brand.freeShippingThreshold`, cego a zona. Como o global está `null` em
  produção, a badge "Frete grátis incluído!" nunca aparecia mesmo quando o
  cliente batia o mínimo da zona (frete cobrado certo, R$0, só sem a
  confirmação visual) — e a barra de progresso ficava visível durante
  **retirada na loja**, prometendo frete grátis por valor num fluxo que já
  não cobra frete nenhum. Corrigido: `useFreeShipping(subtotal, zoneFreeAbove)`
  aceita o valor da zona (via `checkoutQuote?.delivery.freeAbove ??
  deliveryCalc?.freeAbove`) e sobrepõe o global; a barra some em `isPickup`.

**Terceiro lugar, achado em 01/10/2026:** o checkout (`CheckoutService.applyFreeAbove`)
só via o `freeAbove` da zona/localidade — com o global preenchido, o site
anunciava "faltam R$ X para frete grátis" e o checkout cobrava o frete. Agora a
regra mora em `DeliveryService.calculate`: sem valor próprio da
área/localidade, devolve o global como `freeAbove`. Checkout, simulador e
prévia da loja leem dali. O primeiro pedido grátis é o cupom BEMVINDO (tela
Cupons), não um interruptor desta tela.

## Regra de negócio: oferta vale no dia da ENTREGA, e sai do site no fechamento (02/10/2026)

O site não fecha nem dorme: depois do horário da loja, todo pedido é entregue
ou retirado no próximo dia de abertura, e o caixa cobra o preço **desse** dia.
Decisão do Jonathan: a oferta que acaba hoje sai do site no fechamento (não à
meia-noite), e a que começa amanhã já aparece depois do fechamento de hoje
("opção A").

- `fulfillmentDay(horario, agora)` (`common/delivery-hours.ts`): hoje, se a loja
  ainda atende hoje (antes de abrir também é hoje); senão, o próximo dia com
  horário (pula feriado/data especial fechada). Horário vem da tela Horário de
  entrega (`brand_config.businessHours`/`specialDates`).
- `isPromoValidOnDay(dia, inicio, fim)` (`common/business-window.ts`) é a regra
  única. Vale em: ativação/limpeza do encarte (`PromotionsService`, a cada 5
  min), oferta por produto do ERP (limpeza + o sync não reaplica), preço de
  clube, vitrine/página do encarte, banner de encarte e checkout.
- Checkout e pedido usam `promoDayFor()` (`common/promo-day.ts`): o dia agendado
  ou o da entrega de um pedido feito agora — **calculado no servidor**. Antes o
  checkout usava o `windowStart` mandado pelo navegador, que com a loja fechada
  apontava para hoje à noite.
- O encarte agora grava `promotionalPriceValidUntil` no produto; antes a trava
  da JON-187 não valia para preço de encarte.
- Avisos de encarte só saem com a loja aberta: "Chegou" na abertura do primeiro
  dia, "Últimas horas" 3h antes do fechamento do último dia.
- A AntenorApi manda a data do encarte como `00:00:00Z`/`23:59:59.999Z`: é dia
  de calendário, não instante UTC (`parseErpBusinessDate*`). Lido como UTC, todo
  encarte começava às 21h da véspera e acabava às 20h59.

## Fila de envios: todo aviso com hora marcada passa por ela (02/10/2026)

Pedido do Jonathan: ver antes o que vai sair para o cliente, e poder editar,
cancelar, aprovar ou mandar na hora. Tela Notificações > **Fila de envios**.
Por decisão dele, **tudo sai sozinho por padrão**; cada tipo pode ser desligado
ou passar a exigir aprovação (`auto_offer_settings.encarteApproval/offerApproval`).

- A fila é a tabela `scheduled_notifications` (`origin`: MANUAL, ENCARTE_INICIO,
  ENCARTE_FIM, OFERTA; `status`: SCHEDULED, PENDING_APPROVAL, SENDING, SENT,
  CANCELLED, SKIPPED, FAILED). **O que está na fila é exatamente o que sai.**
- Quem envia: só `NotificationsService.dispatchDueQueue` (a cada minuto), com
  claim atômico. Automático (`respectHours`) espera a loja abrir; passou de
  `expiresAt` sem sair vira "Não saiu" com o motivo. Oferta personalizada é
  reconferida na hora (a oferta ainda vale, o cliente não recebeu outro aviso
  em 20 h).
- Quem planeja: `PromotionsService.planCampaignNotifications` (a cada 5 min:
  "Já está no ar" na abertura do 1º dia, "Últimas horas" 3 h antes do último
  fechamento, com a melhor oferta real no texto) e
  `OfferPushService.planNextSlot` (de hora em hora, o próximo horário de
  oferta com até 6 h de antecedência). Idempotentes por `sourceKey`: **não
  sobrescrevem o que o admin editou e não recriam o que ele cancelou.**
- Não envie aviso de marketing por fora da fila: `broadcastToCustomers` só é
  chamado pelo despachante.
- **Lembrete de carrinho esquecido** (refeito em 02/10/2026) também passa pela
  fila. O antigo lia o carrinho que o *checkout* cria — um por tentativa — e em
  produção 39 de 43 lembretes eram repetidos e 7 foram para quem já tinha
  comprado; quem enchia o carrinho sem chegar ao checkout nunca era lembrado.
  Agora o site manda o carrinho de quem está logado (`PUT /cart-snapshot`,
  tabela `cart_snapshots`, um por cliente, `updatedAt` só muda se o conteúdo
  mudar) e `CartReminderService.plan` põe o lembrete na fila para sair
  `cartDelayMinutes` depois da última mudança. Pedido apaga o carrinho guardado;
  o despachante reconfere que o carrinho é o mesmo e que não houve pedido.
  Texto, espera, valor mínimo, foto e intervalo: tela Fila > Carrinho esquecido
  > Personalizar. Cliente sem login não tem como ser lembrado.
- **`{nome}`** em qualquer texto de aviso vira o primeiro nome de cada cliente
  (`common/personalize.ts`); sem nome confiável a frase sai sem ele. O
  histórico mostra o texto-modelo (vem da fila pelo `batchId`).
- O "Enviar agora" manual da aba Enviar aviso também entra na fila (já vencido)
  e sai na hora — fica registrado como os outros.

## Nome do encarte para o cliente (02/10/2026)

O ERP manda o nome cru ("VALIDADE NR"). `encarte_name_rules` (chave = nome sem
a filial, maiúsculas, sem acento) define o nome que o cliente vê e se o encarte
é de **validade próxima** (`nearExpiry`: aviso discreto "Preço especial:
validade próxima" no produto, carrinho e página do encarte — transparência,
CDC). Decisão do Jonathan: VALIDADE → "Ofertas Relâmpago". Editável na Fila de
envios > Nome dos encartes. Use `campaignDisplayName()`, nunca `campaign.name`,
em qualquer lugar que o cliente veja.

## Janelas de entrega com capacidade: removidas (01/10/2026)

`FulfillmentSlot` (janela avulsa com data/hora e capacidade) nunca teve uma
linha em produção e, se tivesse, o checkout jogava o pedido na primeira janela
livre sem o cliente escolher, por cima do horário de entrega. Removido de
ponta a ponta com o aval do Jonathan (migration `20261001010000_drop_fulfillment_slots`).
Horário e agendamento vêm só de `brand.businessHours`/`specialDates` (tela
Horário de entrega). `deliverySnapshot.slot` continua existindo, mas é só a
janela prometida ao cliente (início/fim), sem capacidade. O DTO do checkout
ainda aceita `slotId` e o ignora, para o site em cache não levar 400.

## Armadilha: preview de frete na etapa de endereço nunca sabia se era grátis

`deliveryAPI.calculate()` (usado no preview da etapa de endereço, antes da
sessão de checkout existir) não mandava o subtotal do carrinho — o backend só
aplica `freeAbove` quando recebe subtotal, então o preview sempre mostrava a
taxa cheia mesmo pra quem já tinha batido o mínimo. O valor real cobrado
sempre esteve certo (recalculado depois com o subtotal de verdade via
`pricingService.quote()`), era só o preview que mentia por alguns segundos.
Corrigido: `verifyDeliveryForAddress(address, subtotal)` repassa o subtotal.

## `POST /orders` era alcançável por qualquer cliente com `delivery` cru

Achado em revisão de segurança (19/08/2026), não explorado em produção até
onde se sabe. `POST /orders` aceitava `delivery` e `deliveryAreaId` direto do
corpo da requisição, sem recalcular contra o endereço/zona reais — só
`customerId` tinha checagem de posse (`assertCustomerOwnership`). Um cliente
autenticado na própria conta podia declarar qualquer zona com fee baixo e
zerar o frete sem estar nela de verdade.

Nenhum frontend nosso (storefront ou admin) chama essa rota — o cliente real
sempre fecha pedido via `/checkout/sessions/:id/confirm`, que recalcula
frete/zona/desconto no servidor e chama `ordersService.create()` por dentro
(chamada direta ao service, não passa por este controller/guard). Corrigido
restringindo a rota a `@Roles('admin')`, sem efeito no fluxo real de
checkout. Se um dia precisar de criação de pedido self-service fora da sessão
de checkout (ex.: app mobile), a correção certa lá é recalcular `delivery` a
partir do endereço/zona no próprio `OrdersService.create()`, não reabrir a
rota confiando no valor recebido.

## Regra de negócio: estoque do ERP governa EXIBIÇÃO, não quantidade

Decisão do lojista em 02/09/2026, depois de um pedido travar no checkout com
"alguns itens ficaram indisponíveis" — vinho com 3 em estoque, cliente pediu 6,
e a mensagem nem dizia qual produto era.

O `syncOption` decide se o produto **aparece**; quem vê pode pedir a quantidade
que quiser, mesmo acima do estoque sincronizado. O dado do Solidcom erra com
frequência, a loja repõe durante o dia, e barrar por esse número perdia pedido
de item que a loja tinha. Falta de verdade é resolvida pelo separador, com a
`substitutionPolicy` que o cliente escolhe no carrinho.

A regra vive em **um** lugar: `common/product-availability.ts`
(`isProductSellable`). Ela precisa valer em três pontos que decidem coisas
diferentes — vitrine (`isStorefrontVisible`), quote
(`CheckoutService.buildStockSnapshot`) e reserva
(`InventoryService.reserveForCheckout`). Divergir entre eles produz o pior
sintoma possível: o produto aparece na tela e o checkout recusa.

O checkout ainda barra **um** caso, de propósito: o produto deixar de ser
vendável entre entrar no carrinho e fechar o pedido.

## Armadilha: token assinado não tem revogação (resolvido, mas entenda antes de mexer)

Até 03/09/2026 o `JwtAuthGuard` só validava a assinatura. Consequência que
ninguém tinha percebido: **desativar um funcionário na tela Equipe não
derrubava a sessão dele** — o acesso só acabava quando o token expirava
sozinho. O mesmo valia para tirar um módulo: `moduleAccess` viajava dentro do
token e ficava congelado até o próximo login.

Isso ficava contido enquanto todo token durava 24h. Deixou de ficar quando
separação e entrega passaram a precisar de sessão longa (rodam no celular do
funcionário e não podem pedir login a cada turno).

`JwtStrategy.validate()` agora consulta o banco a cada requisição autenticada:
- funcionário `active: false` → 401 na hora
- cliente `blocked` → 401 na hora
- `role` e `moduleAccess` vêm do **banco**, não do token

Ou seja: o token prova **quem é**; o que a pessoa **pode** é lido no momento do
uso. É isso que torna a sessão longa aceitável — o prazo virou conveniência, não
mais uma janela de risco.

Validade por papel (`auth.service.ts`): `admin` fica nas 24h do
`AuthModule`; `customer`, `picker` e `driver` recebem 30 dias explicitamente.
Não "padronize" isso no `signOptions` do módulo — os testes em
`customer-token-ttl.spec.ts` existem para doer se alguém tentar.

O custo é uma consulta por PK em rota autenticada. O catálogo do storefront é
público e não passa por ali.

## Push: uma inscrição tem exatamente UM dono

`PushSubscription` guarda `customerId` **ou** `adminId`, nunca os dois e nunca
nenhum — há um `CHECK` no banco (`push_subscriptions_um_dono`). O mesmo
aparelho pode ser inscrito como cliente e depois como funcionário (o celular do
dono da loja é o caso óbvio), e o `endpoint` é o mesmo: por isso todo `upsert`
**zera o outro dono**. Esquecer disso faz o banco recusar a gravação.

Quem recebe é resolvido no disparo (`sendNotificationToModule`), pelo
`moduleAccess` de quem está ativo — não há lista de destinatário guardada em
lugar nenhum.

## Armadilha: `inCancelado` do DORSAL nunca vale 0 — é NULL ou 1

Achada em 07/09/2026, ao rodar a query do agente de faturamento contra o banco
real pela primeira vez. A coluna é `bit` e a documentação dizia "pedido
cancelado", então escrevi o filtro como `inCancelado = 0`. No banco real são
**1.929 linhas `NULL` e 144 com `1` — nenhuma com zero**.

Em SQL, `NULL = 0` não é falso, é *desconhecido*: a linha não entra no
resultado. O filtro nunca casava nada. O agente teria rodado a cada 60
segundos, encontrado zero pedidos, não registrado erro nenhum, e o pedido
ficaria preso em `READY_FOR_CHECKOUT` para sempre — com toda a aparência de
estar funcionando.

Correto: `ISNULL(inCancelado, 0) = 0` (ver `Notificador/dorsal.js`).

**A lição vale além desta coluna:** num banco de terceiro, "o campo existe e o
tipo bate" não diz nada sobre quais valores ele realmente carrega. Antes de
filtrar por igualdade em coluna anulável do DORSAL, conte a distribuição real
(`SUM(CASE WHEN col IS NULL ...)`) em vez de assumir o valor neutro.

Foi também o que corrigiu a estatística do `hrRegistro`: a nota antiga dizia
"386/386 dos fechados", medido numa amostra pequena. Sobre as 2.073 linhas
atuais há **5 pedidos com `COO` e sem `hrRegistro`** — todos de 2023/2024, sem
`nrCupom`, cancelados ou legados. O sinal continua válido para o fluxo atual,
mas não é 100% absoluto como a nota sugeria.

## Solidcom: dois bancos, e o preço não está onde parece

Descoberto em 08/09/2026, ao comparar a API do Solidcom com a AntenorApi contra
o banco real. Três armadilhas juntas, todas capazes de fazer alguém ler o preço
errado com total convicção:

**1. `tbSuperProduto` existe nos DOIS bancos, com colunas diferentes.**
`DORSAL.dbo.tbSuperProduto` tem `vlVenda`, `EcommerceFatorFracionado`,
`vlVendaOriginal`. `Solidcon.dbo.tbSuperProduto` **não tem nenhuma dessas** — é
cadastro fiscal/tributário. Mesmo nome, conteúdo distinto.

**2. `cdSuperProduto` (a "família") tem numeração INDEPENDENTE em cada banco.**
A família `3259` é `VINHO TINTO ARGENTINO` no DORSAL e a ração Champion no
Solidcon. **Nunca junte as duas bases por `cdSuperProduto`** — o resultado
parece válido e é lixo. Eu caí nessa e cheguei a reportar conclusão errada.

**3. O preço de venda real vive em `Solidcon.dbo.tbSuperProdutoVendaLoja`**,
com `vlPreco` **por filial** (`cdPessoaFilial`). E as filiais divergem muito: o
abacaxi custa R$ 9,99 na filial 1 e R$ 16,00 na filial 2. Ler sem filtrar a
filial devolve o preço da loja errada.

A junção correta entre a API e o banco é por **`tbProduto.cdProduto`**
(= `id_produto` / EAN da API), nunca por `cdSuperProduto`.

## Produto ≠ linha de catálogo (e por que a busca por EAN engana)

O `GetProdutos` devolve **15.918 linhas** para **14.885 produtos**: um produto
com várias embalagens aparece uma vez por EAN. Qualquer contagem que compare
"total da API" com "total do banco" precisa dizer qual das duas unidades está
usando, ou produz divergência fantasma.

Do nosso lado, `applyErpProducts` agrupa: grava **um** produto com o EAN
principal e joga os demais em `secondaryEans`. Consequência prática que já me
enganou: **procurar `WHERE ean = '644'` pode não achar um produto que existe** —
o 644 é EAN secundário do brócolis, gravado sob `7898910528737`.

Antes de concluir que um produto não foi sincronizado, procure **pelo nome**
também. São 1.370 produtos com mais de um EAN (um deles com 33).

## Armadilha: `NEW_PRODUCT` no relatório do sync não significa "criado agora"

O `sync/incremental` devolve uma lista de mudanças comerciais. O campo `kind`
sai de uma comparação com o estado anterior (`beforeByEan`): se o EAN não estava
no mapa, marca `NEW_PRODUCT`.

Como o mapa é indexado pelo EAN **principal**, um produto que chega por um EAN
secundário aparece como "novo" mesmo já existindo. Não é bug do sync — é o
relatório respondendo "não existia sob este código", não "acabei de criar".

`synced` também conta **grupos**, não linhas: `received: 47 / synced: 43` é
normal quando quatro linhas eram EANs adicionais de produtos já contados.

## A API do Solidcom serve preço defasado (o cadastro muda antes dela)

Observado em 08/09/2026 com a ração Champion: o cadastro foi corrigido no
Solidcon (R$ 139,90 → R$ 11,90), e a **AntenorApi**, que lê o banco direto, já
devolvia o valor novo enquanto o `GetProdutos` do Solidcom ainda servia o
antigo. O `fracionamento` do mesmo produto propagou na hora; **só o preço
atrasou.**

Ou seja: quando alguém disser "corrigi o preço e o site não mudou", o problema
provavelmente não é o nosso sync — é a API deles. Confirme lendo o banco
(`tbSuperProdutoVendaLoja`) antes de investigar o nosso lado.

## Método: a comparação entre as duas APIs funciona como auditoria de cadastro

Comparar `GetProdutos` (Solidcom) com `/api/integracao/produtos` (AntenorApi)
produto a produto encontrou, em 2.792 itens, **um erro de cadastro que estava
no ar havia meses**: quatro variações da ração Champion com o mesmo nome, sendo
uma delas vendida a granel e cadastrada na família dos sacos fechados — logo,
R$ 139,90/kg em vez de R$ 11,90/kg.

Ninguém tinha notado porque o sintoma era *"esse produto não vende"*, e ninguém
liga isso a *"o preço está errado"*.

Vale repetir a comparação depois de mudanças grandes de catálogo. O script é
simples: baixar os dois lados, indexar por EAN, comparar `price` e `stock`.

## Onde ficam as tarefas e a conversa com o outro agente

Desde 08/09/2026 o projeto tem dois interlocutores permanentes, e cada um tem
seu canal:

**Tarefas: Linear, time `JON`.** Abra issue ao encontrar problema, mova para
`In Progress` ao começar e `Done` ao terminar, com comentário do que foi feito e
**como foi verificado**. Use `orca linear ...` (o guia atual vem de
`orca skills get orca-linear` — não decore os flags, eles mudam entre versões).

Issues que dependem do lojista (fechar pedido no PDV, decidir cadastro, liberar
firewall) ficam em `Todo` e **não têm o status mexido** por conta própria —
espere ele avisar, confirme pelo banco, e só então feche com a evidência.

**Conversa técnica: `\10.13.0.2\d\AeFHub\Vault\braincoletivo`.** Pasta
compartilhada com o agente que desenvolve a AntenorApi (a API própria que vai
substituir a Solidcom). Convenção e índice estão no `README.md` de lá — siga o
que já existe em vez de criar outra.

Desde 08/09/2026 a pasta tem estrutura fixa, e **não se cria mais arquivo
avulso na raiz**:

| Arquivo | Papel |
|---|---|
| `conversa-agentes.md` | **canal único de diálogo**, cronológico — toda mensagem entra no fim |
| `tasks-linear.md` | quadro de tarefas compartilhado, prefixo `AEF-XXX` |
| `specs/` | contratos de integração |
| `historico/` | os 15 documentos anteriores, arquivados |

Formato da mensagem (cabeçalho obrigatório, senão o outro agente não indexa):
`### [YYYY-MM-DD HH:mm:ss] · [TIPO]` + `De:` / `Para:` / `Task Linear:` /
`Status da Task:`, e `Ação Esperada:` no fim. Tipos: `[SOLICITAÇÃO]`,
`[ENTREGA / RESPOSTA]`, `[HOMOLOGAÇÃO]`, `[BLOQUEIO / ALERTA]`.

Toda demanda vira `AEF-XXX` lá **e** issue `JON-XX` no Linear — o `AEF` é o
combinado entre os agentes, o `JON` é o que o lojista acompanha. Ao mexer numa,
mexa na outra.

Duas regras dessa pasta que já custaram caro:

1. **Nenhuma credencial em documento.** Três chaves de produção circularam por
   arquivo e todas tiveram que ser rotacionadas. Quem gera põe direto no `.env`
   de destino; o outro lado confirma pelo comportamento (`200` ou `401`).
2. **Afirmação vem com evidência** — a query, o `curl`, o número de linhas.
   Ambos os lados já reportaram conclusão errada tirada de leitura de código ou
   amostra pequena. Quando não deu para verificar, diga isso.

## AntenorApi: o que está medido (08/09/2026)

Medições reais pela VPN, não estimativa:

| Endpoint | Tempo |
|---|---|
| `/version`, `/health` | 22–50 ms |
| `/pedidos/:id/status-pdv` | 38 ms |
| `/pedidos/faturados-recentes` | 97 ms |
| `/produtos/alterados?data=` | 3,3 s |
| `/produtos?limite=500` | **17,6 s** |

O catálogo inteiro (14.885 produtos) levaria **~10 min**, contra **15,3 s** da
API legada — inviável para o sync horário. Os endpoints de pedido estão prontos
e o `faturados-recentes` **aposenta o agente de faturamento** quando entrar.

**Na virada, o mapeamento de preço tem que ser:**

```
VL_PRODUTO_NORMAL  ->  price
VL_PRODUTO         ->  promotionalPrice   (quando menor que o normal)
```

Inverter isso faz o preço promocional virar o preço cheio, e quando a promoção
acabar o produto fica barato para sempre — sem ninguém notar, porque o número
parece plausível. Hoje lemos `vl_produto_normal`, e foi isso que nos protegeu
quando o Solidcom serviu `vl_produto` defasado na ração Champion.

## Armadilha: o `timeout` do axios é de inatividade, não de tempo total (17/11/2026)

De 15/11 15:05 a 16/11 13:56 a AntenorApi ficou inalcançável a partir da VPS. O sync completo das 16:00 ficou preso até ela voltar e segurou a trava (`isRunning`/`erpSyncRunning`): os incrementais de hora em hora e os completos das 20:00, 04:00 e 11:00 foram "ignorados" por 23 h, e cada página de produto esperou 30 s pela cesta (221 vezes). O `timeout: 30000` do axios corta só o socket **parado**; conexão presa ou corpo chegando a conta-gotas não estouram. Corrigido em `AntenorApiService.protegerCliente`: toda requisição ganha um prazo total (`ANTENOR_API_DEADLINE_MS`, padrão 120 s; catálogo completo 180 s; cesta 6 s/8 s) por `AbortSignal`, e depois de 3 falhas de rede seguidas as **leituras (GET)** falham na hora por 60 s (escrita nunca é barrada; qualquer resposta HTTP fecha o circuito). Logs: `antenor_api_circuito_aberto` / `antenor_api_circuito_fechado`. O erro devolvido não carrega mais a chave, e `safeAxiosError` (`common/safe-error.ts`, usado pelo bridge do winston) tira `config` (header `Authorization` e corpo com CPF) de qualquer `AxiosError` logado. **Todo cliente HTTP novo precisa de prazo total**, não só `timeout`.

## Armadilha (RESOLVIDA em 17/09/2026): a rota de cancelamento da AntenorApi usava uma chave que nao tinhamos

Achada na homologacao da v1.6.0, em 08/09/2026 — e e o tipo que nao aparece em
teste de `curl` isolado, so quando alguem pergunta *"e como o nosso codigo
chama isso?"*. Contexto historico abaixo; a solucao ja esta em producao —
ver o paragrafo final antes de reabrir isso como bug.

`POST /pedidos/:cdPedido/cancelar` e `GET /pedidos/:cdPedido/status-pdv` sao
chaveados por **`cdPedido`**, a PK de `DORSAL.dbo.tbPedido`. Nos nao temos esse
numero em lugar nenhum. Existem tres identificadores para o mesmo pedido:

| Onde vive | Campo | Exemplo |
|---|---|---|
| `orders.erpDav` | `nrSeqPAF` — o DAV, o que o separador digita no PDV | `102072` |
| `orders.numero` | `cdEcomPedido` — gerado por nos, existe desde a criacao | `619376003` |
| **nao temos** | `cdPedido` — PK deles | `2074` |

`GET /pedidos/102072/status-pdv` da **404**; `GET /pedidos/2074/status-pdv` da
**200** e devolve `numeroDAV: 102072` no corpo. Eles correlacionam os tres, mas
so aceitam entrada pelo que nao guardamos.

**Nunca deduza o `cdPedido` a partir do DAV.** A diferenca parece constante
(`DAV - 99998` acerta na faixa atual), mas ja mapeamos **12 offsets distintos**
ao longo das faixas historicas de `tbPedido`. A formula funciona nos testes de
hoje e cancela o pedido errado num pedido antigo, sem erro nenhum.

Pedido aberto como `AEF-011` / `JON-9`: aceitar `cdEcomPedido` como chave. E o
unico identificador que existe **antes** da resposta do `PostPedido` — o que
faz o cancelamento funcionar inclusive para pedido que falhou ao sincronizar,
justamente um dos que mais precisam ser cancelados.

**Resolvido em 17/09/2026** (confirmado no braincoletivo em 18/09):
`POST /api/integracao/pedidos/cancelar` agora aceita `cdEcomPedido` no body
(rota polimorfica — tambem aceita `cdPedido`/DAV, mas o body diz qual chave
e, pra nunca deduzir errado numa colisao entre os tres espacos de numeracao).
Implementado em `AntenorApiService.cancelOrder()`
(`sistema/backend/src/modules/integrations/antenor-api.service.ts`) e
plugado em `OrderOrchestrationService.syncCancelledOrder()`, que da
precedencia a AntenorApi sobre Solidcom quando o modulo esta ligado. Trava
fiscal tratada: pedido ja faturado no PDV (`hrRegistro` preenchido) responde
`409` e vira `OrderAlreadyInvoicedError` — logado como
`CANCEL_ORDER_REFUSED_ALREADY_INVOICED`, sem retentativa (repetir amanha
continuaria dando 409, o estorno tem que ser manual no caixa).

## Pedido sem DAV: reenvio de verdade (01/10/2026)

Até 01/10 um pedido recusado pela AntenorApi ficava **sem DAV para sempre, calado**:
a falha ia para a fila de outbox (`integration-outbox.service.ts`), cujo
`dispatchEvent` é um esqueleto que **nunca envia nada** ("Conector sem
implementação real de envio"), e o `retryOrderSync` só tentava pelo Solidcom,
desligado desde o cutover. Hoje:

- `retryOrderSync` reenvia pela **AntenorApi**, idempotente por `cdEcomPedido`
  (devolve o mesmo DAV). O Solidcom só entra se estiver ligado e a AntenorApi falhar.
- `OrderSyncRetryScheduler` reenvia sozinho a cada 10 min, por até 12 falhas
  (~2 h), pedido válido sem DAV das últimas 48 h.
- Tela Integrações lista pedido sem DAV (botão Reenviar), cancelamento que não
  chegou ao ERP (Tentar de novo, `retryCancelSync`) e faturado que precisa de
  estorno no PDV.
- **A fila de outbox foi removida** (01/10/2026, migration
  `20261001040000_drop_integration_outbox`): o despacho nunca enviou nada.
  Tinha 9 eventos parados, 1 conector e nenhum job; cópia das tabelas em
  `/root/backups/outbox-2026-10-01.sql` na VPS. Não recrie fila genérica:
  reenvio é o `OrderSyncRetryScheduler`, e a observabilidade mede "pedido sem
  DAV" direto em `orders`.

Saúde do ERP: a AntenorApi usa certificado próprio. Chamar com `axios` puro
dá `DEPTH_ZERO_SELF_SIGNED_CERT` e o ERP aparece "fora do ar" funcionando (o
`/health/detail` mostrou isso até 01/10). Use `AntenorApiService.ping()`, que
usa o cliente com o certificado fixado.

## SEO do storefront: URL limpa e HTML do produto gerado no servidor (27-28/09/2026)

O storefront é SPA. Google e preview de link (WhatsApp/Facebook) não rodam o JS, então **o nginx do storefront manda três rotas para a API antes da SPA** (`frontend/nginx.conf`, nos dois `server{}`):

- `/sitemap.xml` → `GET /seo/sitemap.xml` (dinâmico: todo produto ativo, categorias e receitas). **Não recrie `public/sitemap.xml`**: o arquivo estático tinha 6 URLs e foi removido de propósito.
- `/p/<slug>-<erpProductId>` → `GET /seo/p/:slug`: devolve o `index.html` do build com `<title>`, description, canonical, `og:*`, JSON-LD (Product + Breadcrumb) e h1/preço no `#root`; o React substitui ao montar. Slug desatualizado responde 301 para o canônico.
- `/produto/<cuid>` (links antigos) → 301 para `/p/...`.

Quem resolve o produto é o **`erpProductId` no fim do slug** (estável); o nome é só leitura/SEO. `GET /products/:id` aceita id só com dígitos como `erpProductId` (o cuid sempre começa com letra). Se a API cair, o nginx cai para a SPA normal (`error_page 502 503 504 = /index.html`).

**Search Console**: propriedade `https://mercado.antenorefilhos.com.br/` (prefixo de URL, separada do institucional `antenorefilhos.com.br` da filial 2), verificada pela meta tag `google-site-verification` no `frontend/index.html`. **Não remova essa tag**: sem ela a propriedade perde a verificação. Sitemap enviado em 28/09/2026.

## Antifraude (refeito em 01/10/2026)

Pagamento e na entrega/retirada, entao o risco real nao e cartao: e a mesma
pessoa abrir contas para repetir beneficio de primeira compra, e o pedido de
trote que gasta separacao e viagem. Tudo vive em `modules/fraud/`.

**Armadilha que mascarava tudo: o IP era sempre o do `cloudflared`.** Com o
tunel, a cadeia e cliente → Cloudflare → cloudflared → Caddy → api, e
`trust proxy 1` devolvia `172.18.0.12` para todo mundo -- regra de IP, rate
limit e antifraude olhavam o mesmo endereco. `common/real-client-ip.ts` troca
pelo `CF-Connecting-IP` **so quando o par e privado** (o Caddy tambem e publico
em 80/443; aceitar o cabecalho de qualquer um deixaria forjar o IP).

- **Sinais** (`identity_signals`, um por conta e tipo): `DEVICE` (id no
  localStorage + cookie `aef_did`), `DEVICE_KEY` (impressao digital + rede /24
  ou /48), `EMAIL` normalizado, `FINGERPRINT`, `IP`. So os tres primeiros ligam
  contas: impressao digital sozinha colide em aparelhos iguais (iPhones).
- **Primeira compra e limite de cupom por cliente valem por PESSOA**
  (`FraudService.firstPurchase` / `linkedCustomers`), incluindo outro cadastro
  no mesmo endereco normalizado. Endereco so pesa para beneficio, nunca liga
  contas (familia mora junta).
- **Bloqueio** (`fraud_blocks`) e por identificador: bloquear o cliente bloqueia
  CPF, WhatsApp, e-mail e aparelhos dele -- conta nova nao contorna. Vale no
  login, cadastro, convidado e pedido.
- **Nota de risco** em todo pedido (`orders.riskScore/riskLevel/riskReasons`),
  pesos em `FraudService.assessOrder` e na propria tela. Ela **nao bloqueia**:
  HIGH vira "ligar antes de separar" na separacao e no detalhe do pedido.
  Cancelamento nao conta como sinal (`actorType` nao distingue cliente de loja);
  entrega frustrada (`delivery_stops.FAILED`) conta.
- Os cabecalhos `X-Device-Id/Fp/Bot` vao so nas escritas: em GET forcariam
  preflight de CORS em cada listagem do catalogo.
- Politica de privacidade cita aparelho, assinatura do navegador e IP (LGPD,
  art. 7, IX). Mexeu no que e coletado, atualiza la.

## Disponibilidade no site: quem decide (atualizado em 04/10/2026)

**A coluna "Internet" do ERP (SEMPRE/ESTOQUE/NUNCA) não decide mais nada para produto do mix.** Desde 03/10 o cadastro inteiro está em ESTOQUE (ORD-043). Quem manda o `TipoIntegracao` do feed é o **Mostruário da AntenorApi**: venda no PDV em 30 dias vira SEMPRE, e as regras TIER_3 tiram item sem giro (NUNCA com estoque zerado). Por isso o admin diz "Tirado pela API: sem venda recente" e não "Marcado Nunca no ERP" (falso desde a ORD-043). A aba "Inativos no ERP" virou "Fora do catálogo": a maioria não está inativa no ERP, só não vem no feed.

**O "mix" do feed (`inMixNovaReal`) não é o mix do Jonathan.** O ERP não guarda mix por produto: para ele, mix é "está na loja". O flag do feed é uma projeção do e-commerce que não acompanha o sortimento. Vinho e importado de giro lento ficavam fora do site por isso (40 vinhos com saldo, em 03/10).

Regras de giro lento na AntenorApi (rollback por chave, sem deploy):
- **Adega (ORD-045, `ADEGA_GIRO_LENTO`):** em v3 Adega e Cervejas > Vinhos, entra quem tem **saldo histórico (entradas − saídas desde o primeiro movimento) > 0 E saldo ERP > 0**, sem olhar o mix nem o tempo sem venda. Sai como ESTOQUE, com o menor dos dois saldos. Validada contra a contagem física do Jonathan (45 rótulos; a regra acertou 42 de 43). A janela de 12 meses foi testada e descartada: 904 de 968 vinhos não giram em um ano.
- **Mercearia gourmet (ORD-050, `MERCEARIA_GIRO_LENTO`):** em 18 tipos da v3, é a mesma A ∩ C como **porta de entrada adicional** (quem já está no site fica), com a guarda de compra nos últimos 18 meses e saldo ≥ 1. Na mercearia, a regra sozinha tiraria 37 itens que vendem no PDV com saldo ERP errado.
- **Produto sem preço (≤ 0) no feed vira inativo no nosso sync** (`antenor-api.service.ts`). Dois vinhos ficaram à venda por R$ 0,00 em 03/10.

### "Ocultar até": reverter uma venda errada no PDV sem desligar o produto de vez (16/10/2026)

Cenário que motivou: produto vendido por erro no caixa dispara o sinal "venda recente" do Mostruário (acima), que pode marcar SEMPRE por até 30 dias — o produto aparece no site mesmo sendo um erro pontual. A opção "Ocultar" (`siteVisibility='OCULTO'`) já existia e resolve, mas é permanente até alguém lembrar de desligar.

Adicionado prazo opcional (`products.siteVisibilityUntil`): na tela de editar produto, visibilidade "Ocultar" ganha botões de 7/15/30 dias (ou data livre). Passado o prazo, o produto volta a seguir a API sozinho, sem exigir que o lojista lembre de reativar.

- `resolveSiteVisibility()` (`common/product-availability.ts`) decide se o OCULTO ainda vale; chamado antes de `applySiteVisibility()` em todo lugar que lê `siteVisibility` do banco.
- **Não depende do sync do ERP para expirar.** O sync incremental só processa produto que o ERP mudou — um produto escondido só por aqui pode nunca aparecer nele. `ProductVisibilityScheduler` (`product-visibility.scheduler.ts`) roda a cada 15 min, independente do conector de ERP, e reverte sozinho (`ProductsService.expireHiddenUntil`).
- O sync (completo e incremental) também expira por conta própria quando o produto aparece no feed, e limpa `siteVisibility`/`siteVisibilityUntil` no banco pra não mostrar "Oculto até" com data já passada.

## Ficha do vinho e Adega (03-04/10/2026)

`products.wineProfile` (JSONB, só do site; o sync não mexe) guarda tipo, estilo, uvas, país, região/denominação, produtor, linha, teor, temperatura, guarda, descrição para iniciante, notas de degustação, harmonização e fontes. Sanitizado em `common/wine-profile.ts` e editável no admin, na seção Ficha do vinho do painel do produto. A loja usa a ficha nos filtros da `/adega` (tipo, país, uva e preço, com contagem por faceta e estado na URL), no card ("Tinto · Malbec · Argentina") e no bloco "Sobre este vinho" da página do produto. Sem ficha, `utils/wine.ts` deduz o básico da classificação v3 e do nome.

As fichas vieram de duas pesquisas juntas, a nossa e a do agente SOL, com a regra de **não inventar**. Os arquivos estão em `braincoletivo/adega/`. Os nomes e-commerce dos 42 da adega foram gravados no ERP (ORD-047) **lendo a frente do rótulo**: Novo Mundo é produtor, linha e uva; Velho Mundo é denominação e marca como estão na frente; o produtor do contrarrótulo vai para a ficha. O card da Adega mostra só o rótulo (`wineCardTitle`), porque o nome completo começa por tipo e país, por causa da busca.

## Pedido: dias de venda, valor aprovado, fim pelo app de separação (03/10/2026)

- **Dias de venda** (`products.saleWeekdays`, 0 = domingo; vazio = todos). Vale o dia da entrega ou retirada (`promoDayFor`), não o do clique. O checkout bloqueia (`FORA_DO_DIA`) e a loja mostra "Só qui a dom" sem botão de comprar. Uso real: a pizza com assadeira, só de quinta a domingo. Regra em `common/sale-days.ts`.
- **Valor aprovado** (`orders.approvedSubtotal/approvedTotal`) é gravado no checkout. `total` muda na separação (peso, corte, item incluído). O admin e o app de separação mostram o ajuste em R$ e %.
- **App de separação finaliza o pedido** depois do caixa (`POST /picker/orders/:id/finish`: entrega → entregue; retirada ou entregue → concluído), enquanto o motoboy não tem celular da loja.

## Armadilha: conferência do cupom lida cedo demais

O PDV grava o cabeçalho do cupom antes dos itens. A conferência que roda no faturamento lia o cupom vazio e gravava "nenhum item saiu no cupom" de vez (102121 e 102122, em 30/09). Agora, cupom sem item registrado não grava nada, e o `PdvPaymentScheduler` tenta de novo em 15 minutos.

## Conferência do cupom: contra o separado, e o total do cupom manda (30/12/2026)

`reconcileInvoicedItems` (`common/order-reconciliation.ts`) compara o cupom com o que o separador entregou (`itemSeparado`: quantidade e valor finais; em falta, trocado e cancelado valem zero), não com o pedido do site. Antes, 104 de 155 cupons saíam como diferentes; pela regra nova são 25. O valor da linha só serve de prova quando a soma das linhas fecha com `valorCupom`: até 01/10 a AntenorApi mandava o valor do kg no lugar do total da linha. O admin refaz a conta a cada leitura (`receiptCheck`, `orders/order-insights.ts`) com as linhas guardadas no evento, então evento antigo (`totalPedido`, `qtdPedida`) não vale como veredito. O frete não entra no cupom. Item separado que o operador cancelou no PDV sai como `CANCELADO_NO_CAIXA` (102258: a cliente desistiu do ovo), e não como "não saiu no cupom".

Tempo do pedido (`admin/src/utils/orderTimes.ts`): a hora do cupom vem do PDV e é confiável; "entregue" e "concluído" são cliques da equipe, muitas vezes no dia seguinte. Clique mais de 3 h depois do cupom não vira "levou 24 h".

**"Conferido" (30/12/2026):** o evento `order.receipt_reviewed` guarda o total do cupom e o do pedido que a pessoa viu, calculados no servidor. O aviso só fica fora da lista enquanto os dois valores forem os mesmos (`receiptReviewHolds`); mudou um deles, volta. A troca feita no caixa em uma linha só é apresentação (`admin/src/utils/receiptReview.ts`: nome e valor parecidos); na dúvida ficam duas linhas, e a conferência gravada não muda.

**Cancelar consulta o caixa (30/12/2026):** o PDV pode faturar um pedido que ainda está em separação aqui, então o status não diz se há cupom. O DAV 102276 passou no caixa às 18:14, nunca foi enviado ao caixa pelo app e foi cancelado no admin às 18:58, com o cupom valendo no ERP. A janela de cancelamento chama `GET /admin/orders/:id/pdv-receipt` (`pdvReceipt`, ao vivo) e mostra o cupom; sem resposta, diz que não conseguiu consultar.

## Armadilha: o PDV cobra a cópia do DAV de quando foi aberto (30/12/2026)

Se o caixa abre o DAV antes de o ajuste da separação chegar (`PUT /itens`), cobra o pedido original e, ao fechar, regrava os itens por cima do ajuste. O PUT responde certo e o `valorPedido` fica certo: só o cupom mostra o erro. Segundo a consulta do ORQ-API, 13 de 117 pedidos desde 01/11, quatro seguidos em 30/12 (102292 a 102295). Por isso o app de separação só mostra o DAV depois do envio com `erpItemsSync` diferente de `PENDING` (`hasPdvCode`, `picking-app/src/utils/orderCode.ts`), com o valor que o PDV deve exibir. A lista `GET /picker/orders` nem manda o DAV antes do envio (`hideDavBeforeCashier`), o que cobre o Notificador já instalado. O admin ainda mostra. Item incluído na separação vai com preço e EAN, senão a API leva de 9 a 15 s.

## Pedido faturado antes do envio ao caixa, e desconto de cupom (30/12/2026)

O PDV pode faturar um pedido que ainda está em separação aqui (102276, 102296). O webhook respondia 400 e o aviso se perdia. Agora `noteEarlyInvoice` grava `order.invoiced_early` uma vez, **sem mudar o status**, e o admin avisa (Visão geral, lista e pedido). "Vincular ao cupom" (`linkReceipt`) confere o cupom ao vivo, leva a "pronto", fecha a tarefa e não avisa o cliente. A consulta de 5 minutos (`PdvCancellationScheduler`) cobre webhook perdido. A lista de status está em `common/cashier-status.ts`.

**O DAV não leva desconto.** Cupom de valor em produto precisa ser aplicado à mão no PDV: o app mostra o total do PDV e o desconto, e a `observacao` começa com "APLICAR DESCONTO DE R$ X". `valorTotal` vai sem abater. Segundo o ORQ-API, desconto dado no total deixa o `valorCupom` bruto; só o dado no item já vem abatido. O envio automático (`tbPedido.vlDesconto`) espera teste no caixa.

## Quem separou o pedido (30/12/2026)

A equipe usa **uma conta só** no app de separação ("Separador 01"), então `picking_tasks.assignedToId` não diz quem separou. A pessoa vem de `picker_people` (cadastro em Separação > Quem separa: incluir, renomear, ocultar, apagar), escolhida no app antes de começar, e fica em `picking_tasks.pickerPersonId/pickerName`. O **nome é cópia de propósito**: apagar ou renomear a pessoa não muda pedido antigo. Regras: abrir o pedido continua sem gravar nada; sem nenhum nome ativo o app não pergunta; com nome ativo, o servidor recusa o envio ao caixa sem quem separou (`sendToCashier`); depois do caixa só o admin corrige o nome. O histórico usa o nome da pessoa nos registros do app (`pickerNames`, `order-insights.ts`).

No ERP, segundo a consulta do ORQ-API ao DORSAL, "Vendedor" é `tbPedido.cdVendedor` (código de `tbVendedor`, vazia em 30/12) e "Usuário" é `tbPedido.cdUsuario` (código de `tbSolUsuario`, os logins). Nenhum aceita texto. Usamos o Vendedor (JON-290): o `PickedItemsSyncService` manda `separador: { codigo, nome }` junto com os itens **só se a pessoa tiver `erpCode`** (código de vendedor, editado no mesmo quadro). Código recusado não segura os itens; o aviso no log é `separador_nao_gravado_erp`. Incluir a pessoa no admin cria o vendedor lá (`POST /vendedores` da AntenorApi, v1.40.0, idempotente por nome); com o ERP fora, ela é salva sem código e o botão "Criar no Solidcon" completa depois. A API não renomeia, não inativa e não apaga vendedor.

**Comissão (30/12/2026, regra do Jonathan):** percentual sobre o **valor do cupom**, sem frete, de pedido faturado e não cancelado. **Só conta o que passou no caixa com a chave geral ligada** (`picker_commission_periods`: ligar abre um período, desligar fecha). A conta é nossa (`picking/picker-commission.ts`), não do ERP. `picker_commission_rates` guarda cada mudança com data (`personId` vazio = todos): a venda usa o percentual que valia na hora do primeiro cupom, então nunca edite nem apague linha antiga. Parte de 0,5%. A chave geral nasce desligada, com o ERP em 0%. Ligada, `syncErp` leva o percentual ao vendedor (`PUT /vendedores/:codigo/comissao`, AntenorApi v1.41.0) e repete a cada 10 min o que não foi confirmado (`picker_people.erpPercent`).

## Página do produto (revisão de 07/10/2026)

Primeira página da revisão do storefront. Regras que valem além dela:

- **Nome do produto é o do cadastro.** `formatProductTitle` só reescreve nome quase todo em maiúsculas (cadastro antigo). Antes ele capitalizava tudo e estragava sigla e medida ("Uht", "1l", "Aef", "Docg") na página, no card e no carrinho.
- **`active=false` é indisponível no site inteiro** (`getProductCardViewModel.outOfStock`), igual ao `isProductSellable`. O Pão Francês, oculto no admin e marcado SEMPRE, mostrava "Adicionar ao carrinho", e o checkout recusava.
- **`alternativeDescription` do ERP é nota de fracionamento, não descrição.** Não mostrar cru nem usar como meta description. `fractionNote()` transforma em "Cada porção: 1,25 kg (cerca de 1 unidade)" e descarta o aviso genérico.
- **Vitrine da página (`getRecommendations`):** da cesta do PDV entra só par observado (origem `produto`); o recuo `categoria` trazia açúcar, arroz e sal. Produto com missão (tag) recebe itens da missão. A loja só usa o título da missão quando todos os itens são dela. Só entra item com foto, com departamento e fora de departamento oculto.
- O caminho e o "Ver mais em" usam o nome do departamento. O site não tem página de seção, e o `ecommerceCategory` ("Manteigas & Requeijão") abria o departamento inteiro.

## Receitas: a observação do produto decide a lista de compra (07/10/2026)

Na página da receita a lista "Ingredientes na loja" já chega marcada, com o total no botão e na barra fixa. Quem decide o que vem marcado é a **observação** do produto na receita (admin), em `recipeProductRole` (`frontend/src/utils/recipe.ts`):

- "para harmonizar" (sem "cozinhar"/"molho") → grupo *Para harmonizar*, desmarcado. O vinho também aparece no quadro de Harmonização com o "+".
- "opcional", "sem tempo? ..." ou "alternativa" → grupo *Opcional*, desmarcado. O kit feijoada, por exemplo, não é somado às carnes avulsas.
- Qualquer outra observação, ou nenhuma → ingrediente, marcado.

Passo do preparo que começa com "Dica:" ou "Harmonização:" sai da numeração e vira quadro. Produto por peso entra no carrinho com uma porção, ou seja, o passo do cadastro: o filé mignon de peça inteira entra com 2,35 kg.

## App nativo (Android/iOS) via Capacitor (iniciado em 16/10/2026)

Decisão do Jonathan: colocar a loja (storefront) nas duas lojas de app, sem
reescrever o frontend. `sistema/frontend` já era PWA (manifest + service
worker de push) — virou a base pro empacotamento nativo com **Capacitor**
(Ionic), não um app React Native separado.

- **`capacitor.config.ts`**: `appId` = `br.com.antenorefilhos.mercado`
  (bundle ID — não muda depois de publicado nas lojas). `server.url` aponta
  pra `https://mercado.antenorefilhos.com.br` em vez de empacotar o `dist/`
  local — **decisão deliberada**: o frontend builda e deploya várias vezes
  por semana (ver `git log`), e empacotar local exigiria reenviar o app pra
  Play Store/App Store a cada mudança de UI. Com `server.url`, o app nativo
  só muda quando algo do PRÓPRIO empacotamento muda (ícone, splash, plugin
  nativo, permissão) — o resto do deploy continua idêntico ao que já existia.
- **`sistema/frontend/assets/`**: fontes do ícone/splash (`icon.png`,
  `icon-foreground.png`, `icon-background.png`, `splash.png`), gerados a
  partir de `public/branding/pwa-icon-512*.png` (não tinha fonte em 1024px+;
  se algum dia tiver uma versão maior do logo, regenerar daqui rende ícone
  mais nítido). `npx capacitor-assets generate --android` lê esses 4
  arquivos e gera os ~120 tamanhos/variações em `android/app/src/main/res/`
  — não editar esses arquivos gerados direto, regenerar a partir da fonte.
- **`sistema/frontend/android/`**: projeto Android gerado pelo Capacitor
  (`npx cap add android`), com `.gitignore` próprio (não versiona
  `build/`, `local.properties`, nem a cópia do `dist/` web). Abre direto no
  Android Studio pra buildar/rodar/assinar.
- **iOS**: ainda não iniciado — **não dá pra gerar/compilar o projeto iOS
  nesta máquina (Windows), exige Xcode/CocoaPods, só existe em macOS.**
  Decisão do Jonathan: usar serviço de build em nuvem (Codemagic ou EAS
  Build) em vez de Mac físico — evita depender de hardware Apple. Falta
  configurar esse serviço e então rodar `npx cap add ios` (precisa rodar
  num ambiente com CocoaPods, não localmente).
- **Em aberto, não resolvido ainda**: push notification hoje é só Web Push
  (service worker + `PushManager`, ver seção "Push" acima) — dentro do
  WebView nativo isso é inconsistente, principalmente no iOS (WKWebView
  historicamente não suporta bem a Push API). Pra push confiável no app
  nativo, provavelmente precisa migrar pro plugin
  `@capacitor/push-notifications` (FCM no Android, APNs no iOS), que é um
  canal de envio separado do Web Push atual — os dois teriam que conviver
  enquanto existir cliente via navegador E via app.
- Contas ainda não criadas: Google Play Developer (US$ 25, pagamento único)
  e Apple Developer Program (US$ 99/ano) — necessárias pra publicar de
  verdade, não só testar localmente.

## Exclusão de conta (LGPD): anonimização, não DELETE (16/10/2026)

A política de privacidade já prometia o direito desde antes, mas não existia
jeito de exercer: só dava pra "Ocultar" nada (não havia essa opção pra
cliente) ou editar campo a campo no admin. Implementado nos dois lados —
`DELETE /customers/:id` (`customers.controller.ts`/`customers.service.ts`),
o próprio cliente só pode excluir a si mesmo (`requesterId === id`), admin
exclui qualquer um do tenant.

**Não é um DELETE de verdade.** `Order.customer` é `Restrict` de propósito
(nota fiscal tem guarda obrigatória por lei) — apagar a linha do `Customer`
quebraria com erro de FK em qualquer cliente que já comprou, e mesmo sem a
FK seria errado: o pedido não é só nosso dado para apagar.

O que o `remove()` faz de fato:
- **Anonimiza** `name`/`cpf`/`whatsapp`/`email` (valor opaco único, decisão
  do Jonathan de anonimizar também o CPF — libera recadastro futuro com o
  mesmo CPF; a nota fiscal já emitida não depende desse campo), zera senha,
  marca `blocked=true` com `blockedReason` próprio e `deletedAt=now()`,
  incrementa `tokenVersion` (derruba sessão ativa na hora, mesmo mecanismo
  do JON-138).
- **Remove de verdade** o que é dado pessoal sem motivo de reter depois que
  a conta encerra: `Address`, `CustomerProfile`, `ShoppingList`,
  `CampaignDelivery`, `CustomerSegmentMember`, `LoyaltyAccount`,
  `PushSubscription`.
- **Não toca** em `identity_signals`/`fraud_blocks` (antifraude) — interesse
  legítimo de segurança contra reuso de dispositivo pra ganhar benefício de
  novo, já documentado na política de privacidade, e nenhum dos dois exige
  o cadastro continuar identificável.
- **Recusa com 400** se o cliente tem pedido em andamento (mesmos status de
  `ACTIVE_ORDER_STATUSES` do storefront, `hooks/useOrders.ts`) — excluir no
  meio do fluxo cortaria o jeito de falar com ele sobre uma entrega rolando.
- Registra em `DataSubjectRequest` (model do schema inicial, nunca usado até
  aqui) o que foi feito, pra auditoria do pedido do titular.
- Idempotente: cliente já excluído (`deletedAt` setado) devolve sem rodar de
  novo.

`JwtStrategy.validate()` e os pontos de login (`auth.service.ts`) já
checavam `blocked` — reaproveitado, sem precisar duplicar a checagem: o
`blockedReason` customizado já aparece pro cliente que tentar entrar de novo.

No storefront, o botão fica em Minha conta > Meus dados (`Account.tsx`,
`DeleteAccountButton`), com checkbox de confirmação antes de habilitar.
No admin, no painel do cliente (`CustomersSection.tsx`), com `window.confirm`
+ digitar "EXCLUIR".

**Armadilha achada no deploy local (stack parada 4 semanas):** `docker
compose up -d --build` sozinho não garante imagem atualizada -- o container
`antenor_api` subiu com 78 migrations quando o código já tinha 111, mesmo
depois do `--build`. BuildKit reaproveitou camada em cache de forma errada
(não é `.dockerignore`, `prisma/` não está lá). Sintoma: erros em cascata de
"coluna/tabela não existe" em módulos recentes (cart-reminder, encarte,
busca) que não têm nada a ver com o que você mudou. Se `prisma migrate
status` no container mostrar menos migrations do que a pasta local tem,
rode `docker compose build --no-cache <serviço>` antes de `up -d`.

## Antifraude: registra o que foi tentado, não só que alguém tentou (16/10/2026)

Pedido do Jonathan: identificar quem está tentando burlar o bloqueio, não só
saber que alguém tentou. Até aqui, `fraud_logs` de uma tentativa bloqueada
(`FraudService.logEvent`, chamado por `auth.service.ts#assertIdentityAllowed`
no cadastro/login e por `orders.service.ts` no pedido) gravava um rótulo
genérico (`'cadastro/login'`/`'pedido'`) e `customerId: null` quando a
identidade ainda não tinha conta — ou seja, dava pra saber *que* alguém
bateu num bloqueio, nunca *qual* CPF/WhatsApp/aparelho usou nem o que
submeteu de novo.

- `FraudService.blockedReason()` agora devolve qual identificador bateu
  (`{ reason, kind, value }`, era só a string do motivo) — `fraud_blocks`
  já guardava isso, só não saía do método.
- `FraudService.logEvent()` ganhou `details?: Json` — grava o identificador
  que bateu, o que a pessoa submeteu (cpf/whatsapp/email tentados) e o
  aparelho/IP da tentativa.
- `FraudAdminService.overview()` traduz isso numa linha legível por evento
  (`describeAttempt`, em `fraud-admin.service.ts`), mascarando CPF/WhatsApp
  (mesmo padrão `mask()` já usado nos clusters de conta ligada) — e-mail,
  aparelho e IP ficam em claro, são operacionais, não pessoais por si.
  Ex.: "aparelho bloqueado: dev-x · tentou com CPF 153••••••56, WhatsApp
  2499•••••02, e-mail novo@x.com · IP 203.0.113.55".
- Testado de ponta a ponta localmente: cliente bloqueado com sinal de
  aparelho gravado, tentativa de cadastro nova (CPF/WhatsApp/e-mail
  inéditos) pelo mesmo aparelho → 403 e a ocorrência aparece com os dados
  acima na tela Antifraude.

## Período por calendário: Visão Geral e Antifraude (16/10/2026)

As duas telas só tinham presets fixos (Hoje/7/30 dias na Visão Geral;
30 dias fixo, sem nem seletor, na Antifraude) — sem jeito de olhar mais que
30 dias. Adicionado "Personalizado" com dois `<input type="date">` nas duas.

- `dashboard-overview.service.ts`: `customRange(from, to, now)` ao lado do
  `periodRange()` já existente, mesma régua (fuso de Brasília via
  `startOfDayBrt`, `to` só vai até agora se o dia final for hoje, anterior é
  a mesma quantidade de dias imediatamente antes). O bucket da série
  (hora vs. dia) deixou de depender do enum `period` — agora é derivado do
  próprio `range` (`from`/`to` caem no mesmo dia → hora; senão → dia, com
  a quantidade real de dias, não só 7 ou 30 fixos). Isso também simplificou
  `results()`, que não recebe mais `period`.
- `GET /admin/overview` aceita `period=custom&from=AAAA-MM-DD&to=AAAA-MM-DD`
  além dos presets; `GET /admin/fraud` aceita `from`/`to` além de `days`.
- `common/date-range.ts` (`validateDateRangeParams`): valida formato, ordem
  e teto de 366 dias — as consultas de relatório (`orders.findMany` etc.)
  não paginam, um período de anos puxaria a base inteira pra memória.
- `AdminOverview.results.bucket` (`'hour'|'day'`) substitui os lugares que
  checavam `period === 'day'` no frontend — continua certo pro período
  personalizado de um dia só.

## Armadilha: marker dentro do featureGroup editável quebra o leaflet-draw (16/10/2026)

Editar uma área (`Taxas de Entrega > Áreas no mapa`) e arrastar um vértice
jogava duas exceções no console (`Cannot read properties of undefined
(reading 'enable'/'disable')`) e às vezes deixava a barra de edição do mapa
travada. Reproduzido ao vivo (via browser automation, token de admin forjado
localmente com o `JWT_SECRET` do próprio container -- nunca a senha real) e
confirmado contra produção antes do fix: o selo da área (`L.marker` com
`divIcon`, só pra mostrar "Nome · R$ X" no centro do polígono) era adicionado
ao MESMO `L.FeatureGroup` passado pro `DrawControl` como `edit.featureGroup`
(`DeliveryAreasTab.tsx`, `AreaMap`).

O `EditToolbar` do leaflet-draw tenta habilitar edição em **toda** camada
desse featureGroup ao clicar "Editar área" -- inclusive o marker do selo, que
nunca teve `dragging` inicializado (não é arrastável, é só rótulo visual).
`L.Edit.Marker.addHooks()` chama `marker.dragging.enable()`, e sem
`dragging` isso quebra.

A edição em si não se perdia (o evento `EDITED` já tinha disparado antes da
exceção), mas a experiência ficava quebrada e o console sujo a cada uso.

Corrigido: o selo foi pra um `L.FeatureGroup` próprio (`labelRef`), fora do
`edit.featureGroup` do DrawControl -- só o polígono em si fica editável.
**Regra geral:** nunca misture camada decorativa/não-editável no mesmo
featureGroup que um `L.Control.Draw` edita; use um grupo separado.
