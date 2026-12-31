# Roadmap

> **As tarefas vivem no Linear desde 08/09/2026** (time `JON`).
> Este arquivo continua sendo o registro do *porquê* de cada item — o contexto,
> a investigação e as armadilhas. O Linear guarda o *estado*: o que está aberto,
> em andamento e concluído. Quando os dois divergirem, o Linear é a fonte de
> verdade sobre status; este arquivo, sobre motivo.

Regra que vale para tudo aqui: **nada entra sem ser testado em mobile e desktop.**
O cliente chega por WhatsApp e Facebook Ads — mobile é o caminho principal, não o
secundário. Sem barreira de entrada, sem passo confuso para quem nunca usou um app
de mercado.

O plano original era de lançamento, com prazo de ~1 mês (08/2026) para estar no ar
antes da temporada de fim de ano. **Esse plano foi concluído** — as quatro semanas
estão fechadas e ficaram abaixo, em [Histórico](#histórico--plano-de-lançamento-concluído),
porque o detalhe de cada correção segue valendo como memória do projeto.

Daqui em diante o documento é **lista viva**: o que está aberto fica no topo, e o
que fecha desce para o histórico com a data e o commit.

## Em aberto

- [ ] **Notificador: aviso "Pronto para o caixa" com DAV e valor** (JON-291).
      Preparado em 30/12/2026; o Jonathan pediu para implementar só depois das
      festas. Regra e arquivos estão na issue.

- [ ] **Entrar com Google e com Apple na loja.** (pedido em 24/12/2026, a
      partir de uma cliente que não conseguia recuperar a senha) **Google:
      publicado em 24/12** (`GoogleIdentityService`, `customerGoogleLogin`,
      `GoogleSignIn.tsx`; projeto `antenor-e-filhos-518720` no Google Cloud, em
      produção, sem logotipo para não exigir verificação; `GOOGLE_CLIENT_ID`
      vazio desliga). Testado com conta real em 24/12. **Apple: adiado pelo Jonathan em 26/12.** Regras:
      - `customers.cpf` e `whatsapp` são obrigatórios e únicos, e nem Google
        nem Apple informam: no primeiro acesso o cliente completa os dois.
      - Conta que já existe só é ligada por e-mail **verificado** pelo provedor
        (a Apple pode entregar um e-mail mascarado, que não casa com nada).
        CPF ou WhatsApp de conta existente exige provar a posse dela antes.
      - Vale o bloqueio do antifraude, igual ao login comum.
      - Dentro do app (Capacitor) o Google recusa login em WebView: precisa de
        plugin nativo.
      - Depende do Jonathan: projeto no Google Cloud (grátis) e Apple Developer
        (US$ 99/ano, a mesma conta do app iOS). Plano: Google primeiro.

- [x] **Esqueci a senha com código de 6 números.** (26/12/2026) No lugar do link:
      `CustomerLoginCodeService`, `CodeLogin.tsx` (também no login do checkout).
      Sem e-mail ou falha no envio, oferece o WhatsApp da loja. Código automático
      por WhatsApp fica para depois (exige a API oficial da Meta, paga).

- [ ] **App nativo (Android/iOS) do storefront via Capacitor.** (iniciado
      16/10/2026) Decisão do Jonathan: colocar a loja nas lojas de app sem
      reescrever o frontend. Capacitor envolve o storefront React (já era
      PWA) num shell nativo, carregando sempre a versão ao vivo do site —
      deploy de frontend continua sem passo a mais. Detalhe completo em
      [CLAUDE.md](../CLAUDE.md), seção "App nativo (Android/iOS) via
      Capacitor". Feito: projeto Android gerado, ícone/splash a partir da
      arte já existente. Falta: testar o build no Android Studio do
      Jonathan, configurar build em nuvem pro iOS (exige CocoaPods/Xcode,
      não roda no Windows), migrar push pra plugin nativo (hoje é só Web
      Push, pouco confiável dentro do WebView), contas de desenvolvedor
      (Google Play e Apple Developer).

- [x] **Migração de VPS (Hostinger KVM 2) — marco zero do lançamento
      oficial "Antenor & Filhos — NOVA REAL".** (10/10/2026)
      Corte feito às 5h30 (loja fechada, abre 7h), com a loja fechada —
      zero downtime perceptível ao cliente. Detalhe completo em
      [migracao-vps-kvm2.md](migracao-vps-kvm2.md). Três achados reais no
      caminho, todos resolvidos no mesmo dia:
      1. Caddy novo não conseguia emitir certificado do zero nesse arranjo
         (HTTP-01 circular atrás do túnel sem porta pública) — resolvido
         copiando `caddy_data`/`caddy_config` da antiga em vez de deixar
         reemitir.
      2. Bug real, pré-existente, na Home (`vitrinesData?.carrosseis.map`
         sem `?.` extra) ficou visível porque o novo ambiente tornou
         constante um timeout que antes era raro — corrigido e implantado.
      3. Firewall da AntenorApi tinha **duas** camadas de bloqueio pro IP
         novo (rede + allowlist da própria aplicação), travando os
         schedulers de preço/estoque e encartes por ~13h — as duas
         liberadas, confirmado com sync manual de ponta a ponta.
      **VPS antiga (`179.198.122.67`) formatada por completo** no mesmo
      dia, a pedido do Jonathan — sem cópia de rollback. A VPS atual
      (`179.199.155.81`) é a única cópia operacional do sistema.

- [x] **Webhook `produto.alterado` da AntenorApi (JON-33).** (18/09/2026)
      Estava em standby desde 11/09 por dependência circular entre
      `ProductsModule` e `IntegrationsModule` (o handler do webhook precisa
      injetar `ProductsService` no `IntegrationsController`, mas
      `ProductsModule` já importava `IntegrationsModule`). Resolvido com
      `forwardRef()` nos dois módulos — padrão do NestJS pra esse formato
      de ciclo. Endpoint novo:
      `POST /integrations/antenorapi/webhook/produto-alterado`, guardado
      pelo `AntenorApiWebhookGuard` já existente (HMAC, `ANTENOR_API_WEBHOOK_SECRET`
      compartilhado com o webhook de pedido). Não aplica o payload direto —
      reagenda `syncRecentFromERP(1)` (mesma rotina do cron incremental) com
      debounce de 5s pra coalescer rajadas de produtos alterados quase
      juntas.
      **E2E confirmado em produção em 18/09/2026**: `[A1-API]` disparou um
      hit real assinado, retornou `{"received":true,"scheduled":true}`
      (HTTP 201), e o log confirmou o sync disparando de verdade 5s depois:
      `"Sync incremental (1h): 10 mudancas comerciais"`. A `ANTENOR_API_WEBHOOK_SECRET`
      nunca tinha sido preenchida em `.env.production` (buraco achado ao
      testar, não regressão) — aplicada e o container recriado.
      O cron horário continua ligado como rede de segurança; o webhook
      só reduz a janela de defasagem de preço/estoque de 1h pra segundos.

- [x] **Cloudflare na frente da VPS + Tunnel (JON-41).** (17/09/2026)
      `antenorefilhos.com.br` migrado do Registro.br pro Cloudflare (zona
      inteira, não só os subdomínios nossos — domínio é compartilhado com
      site institucional Vercel e e-mail Hostinger). `cloudflared` rodando
      como serviço do compose, IP da VPS não fica mais exposto via DNS
      público. Detalhe completo das armadilhas (import de DNS perdeu
      subdomínios, reuso de conexão TLS do túnel exige SNI explícito por
      rota, HTTPS automático do Caddy cria loop se o túnel manda HTTP puro)
      no [CLAUDE.md](../CLAUDE.md).

- [x] **Fotos de banner quebradas em produção (404) por script rodado só
      localmente.** (17-18/09/2026) `scripts/seed-banner-templates.js` gera
      os `.webp` dos 6 modelos de banner e grava linha no banco apontando
      pra `/uploads/seed-banner-*.webp` — rodei contra o `DATABASE_URL` de
      produção, mas os arquivos ficaram só no disco local
      (`sistema/backend/uploads/`, nunca chegaram ao volume `uploads_data`
      da VPS). Efeito: banco de produção com banners "ativos" apontando pra
      arquivo inexistente no servidor, 404 direto no storefront. Corrigido
      copiando os 8 `.webp` locais pro container (`docker cp` via
      `scp`+`ssh antenor-vps`).
      **Segunda camada, específica do Cloudflare**: depois de corrigir o
      arquivo, a imagem ainda vinha 404 — o Cloudflare tinha **cacheado o
      404 antigo** (`cf-cache-status: HIT`, `Cache-Control: max-age=14400`
      do Caddy). Resolvido com purge cirúrgico via API
      (`POST /zones/:id/purge_cache` com a lista de `files`), não
      "Purge Everything".
      **Lição:** rodar script de seed/import contra `DATABASE_URL` de
      produção sem also enviar os artefatos de arquivo que ele gera é a
      mesma família de bug do "banco parece configurado mas não é" — só que
      em vez de env var, é volume. Confirmar sempre os dois lados (linha no
      banco E arquivo no volume) antes de dar por resolvido. E depois de
      qualquer fix em cima de recurso servido por trás do Cloudflare,
      checar `cf-cache-status` antes de concluir que não corrigiu —
      confirme com purge explícito por URL, não "deve ter propagado".

- [x] **Gatilho de faturamento do PDV — código pronto.** (05/09/2026) O sinal é
      `hrRegistro` na `tbPedido` do banco `DORSAL` — preenchido em 386 de 386
      pedidos fechados e em nenhum não-fechado. `EcommerceSolidconStatus`
      **não serve** no nosso caminho (o pedido 2038 está faturado e continua em
      `1`, porque a transição `5 → 6` pertence à esteira do app coletor, que a
      gente pula de propósito). O polling roda no `Notificador/`
      (`faturamento.js` + `dorsal.js`, somente leitura, 7 testes), porque a VPS
      não alcança `10.13.0.2` — confirmado por teste, é a rede.
      **Query validada contra o banco real em 07/09/2026**: as cinco colunas
      existem com os tipos previstos, e o ciclo completo devolveu exatamente os
      pedidos faturados (liberou 102068 e 102069, deixou o 102071 ainda no
      caixa e o cancelado 102066 de fora). A validação achou um bug que teria
      feito o agente falhar calado: `inCancelado` nunca vale 0, é NULL ou 1 —
      ver CLAUDE.md.
      **Falta ligar de fato**: copiar as quatro `DORSAL_DB_*` para o
      `Notificador/.env` do PC da loja (hoje só estão na máquina do Jonathan).
      O acesso usa a conta `antenorefilhos` (o login `dash` das notas antigas
      não existe mais); avaliar conta dedicada somente leitura.
      **Prova final pendente**: o DAV 102072 está separado e aguardando
      fechamento no PDV — quando fechar, o agente deve detectar sozinho.
      Ver [solidcom-api.md](solidcom-api.md).
      **Atualização 10/09/2026**: o webhook da AntenorApi (JON-23) entrou em
      produção e aposentou esse polling — o disparo agora é em tempo real,
      vindo do lado deles. `FATURAMENTO_POLLING_DESLIGADO=true` aplicado no
      `Notificador/.env` do PC da loja; a checagem de saúde do IDENTITY do
      DAV continua ligada normalmente (mesma conexão DORSAL).

- [x] **Equipe passa a ser avisada no celular.** (03/09/2026) Separação e
      entrega não notificavam nada: `PushSubscription` só aceitava
      `customerId`, então só descobria serviço novo quem lembrasse de abrir o
      app e olhar a lista. Agora a inscrição aceita funcionário, o
      destinatário é resolvido no disparo pelo `moduleAccess` de quem está
      ativo, e os gatilhos são `PICKING_PENDING` (separador) e
      `READY_FOR_DELIVERY` (entregador). **Validado em aparelho real**
      (05/09/2026): os dois avisos chegaram no celular durante o teste da
      jornada, com a inscrição de equipe gravada no banco.
      **Regressão descoberta e corrigida em 17/09/2026**: `.env.production`
      na VPS tinha `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/
      `VITE_VAPID_PUBLIC_KEY` como linhas vazias (nunca preenchidas — o teste
      de 05/09 deve ter rodado contra outro arquivo `.env`, não o de produção
      real), deixando Web Push completamente desligado em produção
      (`"Web Push sem VAPID configurado"` no log). Achado ao investigar o
      mesmo padrão no cutover da AntenorApi (ver item abaixo). Corrigido:
      par de chaves novo gerado via `generate-web-push-vapid.js`, aplicado em
      `.env.production` (backup antes), containers `api`/`storefront`/
      `picking`/`delivery` reconstruídos. Log confirma
      `"Web Push habilitado com VAPID."` em produção.

- [x] **Jornada executada ponta a ponta.** (05/09/2026) Os oito elos rodaram
      contra produção com o DAV 102066, de `order.created` a `order.delivered`,
      com rota `COMPLETED`. **Com uma ressalva que importa:** o `markInvoiced`
      foi chamado à mão, então o pedido foi liberado para entrega sem
      faturamento real no PDV — o elo mecânico está provado, o gatilho real
      não. Falta repetir com uma venda fechada no caixa e o agente ligado.
      Único erro do percurso: item por peso exige `finalWeight` (validação
      correta — conferir se o campo está visível no app do separador).

- [x] **AntenorApi: substituir a integração Solidcom (cutover, JON-17) —
      ativada de vez em produção.** (17/09/2026) O trabalho de 10/09/2026
      ficou completo e validado (12,5s pro catálogo completo contra 15,3s do
      Solidcom, DAV 102080 de ponta a ponta), mas o `.env.production` real
      nunca recebeu as credenciais — achado em 17/09/2026 investigando o
      fallback da vitrine nova (JON-172/173 → AEF-037). Corrigido: chave de
      produção repassada pelo `[A1-API]` via canal privado (nunca em
      documento), aplicada em `.env.production`, `INTEGRATION_ANTENORAPI_ENABLED=true`.
      **Smoke test real confirmou**: `GET /cms/categories/home-vitrines`
      responde com personalidade contextual de verdade (não mais o fallback
      client-side) e produtos reais mapeados pro catálogo local. Sem erro,
      sem fallback disparado nos logs.
      **AntenorApi agora é a integração principal, com fallback automático
      pro Solidcom** se ela falhar numa criação de pedido (implementado em
      17/09/2026, `order-orchestration.service.ts`) — o Solidcom continua
      ligado como rede de segurança, não foi desligado.

- [ ] **Multi-filial: o que o contrato AntenorApi já suporta (JON-36).**
      Mapeado em 17/09/2026, direto nos specs publicados no braincoletivo
      (`contrato-integracao-v1.7.x`, `contrato-vitrines-ecommerce-v1.13.0`).
      **O contrato já é multi-filial de ponta a ponta**: praticamente todo
      endpoint (produtos, preço/estoque pontual, pedidos, vitrines) aceita
      `loja`/`filialId` (`1` = Nova Real, bairro/delivery; `2` = ALF,
      gourmet/delicatessen) — inclusive a idempotência de `cdEcomPedido` é
      escopada **por filial**, não global. **O nosso lado não usa isso.**
      `AntenorApiService` fixa `ANTENOR_API_LOJA` (default `1`) numa única
      env var e manda esse valor pra toda chamada — hoje só falamos com a
      Nova Real, nunca com a ALF. Ir multi-filial de verdade não é só trocar
      a env var: as duas filiais têm catálogo/preço/estoque próprios (a ALF
      é gourmet, mix diferente da Nova Real), então precisaria resolver
      "qual filial" por pedido/cliente — provavelmente atrelado a qual zona
      de entrega ou loja física o cliente escolhe, o que é decisão de
      produto (o storefront hoje não tem noção de "duas lojas", só uma).
      Sem decisão de escopo (vender pra ALF pelo mesmo site? loja separada?
      só administrativo?), não há próximo passo técnico claro.

- [x] **ERP exposto na internet.** `http://45.239.193.56:5000` respondia sem TLS
      e sem autenticação: o catálogo completo (10,5 MB, com preço, custo e margem)
      saía de qualquer lugar, e o mesmo endereço aceitava gravar pedido. Não era
      novo — era como a integração sempre funcionou — mas foi medido em
      08/09/2026. `JON-10` marcado `Done` em 11/09/2026 (mitigação de firewall
      restringindo a porta 5000 ao IP da VPS, descrita no ticket original).

- [x] **Contas B2B retiradas.** (30/09/2026) Decidido: sai do sistema. O
      marco M19 ("B2B/Atacarejo", maio) só existia no servidor e na tela
      "Contas B2B" do admin; em quatro meses nunca teve conta, pedido ou tabela
      de preço. O faturamento dependia de conectores de NF-e e cobrança que a
      loja não usa (a nota sai no PDV), a recorrência era um botão manual e o
      site nunca mostrou preço, mínimo ou aprovação ao comprador. Removidos o
      módulo, a tela, os campos `business*` do pedido e as tabelas
      (migration `20260930000000_drop_business_accounts`, conferida vazia antes).
      Se um dia a loja vender faturado para empresa, o caminho é o convênio do
      ERP, não reabrir isto.

- [x] **E-mail transacional em produção.** (28/08/2026) A `RESEND_API_KEY`
      faltava no `.env` da VPS e a `RESEND_FROM_EMAIL` estava vazia, caindo no
      remetente de teste do Resend — que só entrega para o dono da conta. O
      domínio `antenorefilhos.com.br` já estava verificado desde 12/08; faltava
      apontar o remetente para ele. Com
      `RESEND_FROM_EMAIL="Antenor & Filhos <nao-responda@antenorefilhos.com.br>"`
      o envio para destinatário externo passou a dar 200, o que destrava a
      **recuperação de senha do cliente e do admin** (quebradas em silêncio
      desde sempre) além do alerta do monitor. Ver [CLAUDE.md](../CLAUDE.md).

- [x] **`Logger` do Nest religado.** (28/08/2026) `main.ts` criava a app com
      `logger: false`, então todo `this.logger.*` do backend era descartado em
      produção — foi o que escondeu por meses o aviso de que a `RESEND_API_KEY`
      não estava configurada. Resolvido por **bridge** para o winston
      (`common/nest-winston-logger.ts`) em vez de migrar centenas de call sites:
      conserta o backend inteiro e vale para código futuro. O ruído de boot que
      motivou o `logger: false` original continua filtrado, mas só em
      `log`/`debug` — warn e error passam sempre, inclusive no boot.

- [ ] **Senha do Postgres de produção é o default do `docker-compose.yml`.**
      Achado em 28/08/2026: `POSTGRES_PASSWORD_URLENC` nunca entrou no `.env`
      da VPS, então a `DATABASE_URL` sempre caiu no fallback commitado — e o
      banco aceita, ou seja, foi inicializado com ele. A seção do
      [CLAUDE.md](../CLAUDE.md) sobre "a senha oficial tem `@` e `*`" descreve
      uma senha que nunca valeu em produção. Risco contido (a porta do Postgres
      não é publicada, só o proxy alcança a rede interna), mas é credencial
      conhecida por quem tem acesso ao repo. Trocar exige `ALTER USER` no
      container + as duas variáveis no `.env` + restart coordenado.
      **Jonathan decidiu em 28/08/2026 deixar como está por enquanto.**

- [x] **Ciclo de notificação por IA validado.** (28/08/2026) Rodou cinco vezes
      no dia, com textos gerados de verdade a partir de produtos em promoção
      reais, e o histórico de disparos na tela de Notificações comprova. No
      caminho descobriu-se que o modelo em uso tinha sido descontinuado pelo
      fornecedor em 26/08 — a falha aparecia como "a IA decidiu não avisar",
      porque falha de chamada e recusa editorial eram contadas juntas. Corrigido
      com contador separado.
      **Falso alarme em 17/09/2026**: o log antigo de "NVIDIA_API_KEY nao
      configurada" era de antes do container ser reconstruído -- a chave
      sempre esteve certa em `sistema/.env` (local) e em `.env.production`
      (VPS), confirmado direto no container (`docker exec antenor_api
      printenv`) em 18/09/2026. Sem ação pendente aqui.

- [ ] **Espaços patrocinados: vender banner para fornecedor.** Ideia do
      Jonathan em 28/08/2026. A base já existe: `sponsorName` renderiza o selo
      no banner, e **impressão e clique já são contados** (ligados em
      28/08/2026 — a coleta era a única parte irreversível, porque dado não
      coletado não se recupera depois). Há vigência por data e controle
      criativo (cor, alinhamento, CTA).
      Falta, e **só faz sentido depois de haver tráfego**:
      1. *Anunciante como entidade*, não texto livre. Hoje `sponsorName` é
         string solta e não agrega — não dá para responder "quanto a Ambev teve
         de impressão em agosto". Precisa de cadastro + vínculo banner→anunciante.
      2. *Relatório por campanha/período*, que é o que se entrega ao fornecedor.
      3. *Comercial*: preço do espaço, contrato, faturamento.
      Cuidado de modelagem já identificado: **anunciante não é uma página**.
      `pages` responde "onde aparece" e o caráter comercial é outro eixo — um
      anúncio pode estar na home, na categoria ou no produto, e um banner de
      categoria pode ser editorial ou patrocinado. Misturar os dois foi o que
      deixou o campo `pages` confuso e sem uso até 28/08/2026.
      Pré-requisito natural: **criar espaço de banner na página de produto**.
      Ela não renderiza banner nenhum hoje, e por isso a opção "Páginas de
      produto" saiu do formulário — é inventário novo para vender.

- [x] **`DeliveryArea` removido.** (28/08/2026) Decidido remover em vez de dar
      tela: zero linhas em produção desde sempre, enquanto a checagem morta
      rodava antes das zonas reais em toda requisição de frete e já tinha
      causado um bug (consulta no model errado, que compila e nunca acha nada).
      Saíram o model, as rotas `admin/fulfillment/areas`, `findMatchingArea` e
      o aviso somente-leitura na tela de zonas; `calculateLegacyZone` virou o
      próprio `calculate()`. Migration `20260828000000_drop_delivery_areas`.
      Sobrou documentada a armadilha da coluna `orders."deliveryAreaId"`, que
      apesar do nome guarda id de **zona** — ver [CLAUDE.md](../CLAUDE.md).

- [x] **Admin com framework de teste.** (28/08/2026) `vitest` instalado em
      `sistema/admin` (`npm run test:unit`), ambiente `node` — as regras
      cobertas são puras, jsdom seria peso morto. As regras do formulário de
      banner saíram de dentro do `StoreBannersManager.tsx` para
      `src/utils/bannerRules.ts` e ganharam teste; no caminho apareceu que a
      regra de `pages` estava **escrita duas vezes** (seletor de slot e aplicar
      modelo), agora unificada em `resolvePagesForSlot`.
      O teste de paridade do overlay **continua morando no storefront** de
      propósito: movê-lo para o admin só inverteria qual pacote faz o import
      cruzado, sem eliminar a assimetria.

- [x] **Monitor de produto sumido.** (28/08/2026) Rede de segurança para a
      classe de bug do "Limão kg": cruza o `syncOption` do banco com o do ERP e
      alerta por e-mail quando um produto marcado `SEMPRE` no Solidcom não está
      aparecendo na loja. Roda 03:30, de propósito **antes** do sync completo
      das 04:00 — é o sync completo que corrige o dado, então checar depois dele
      nunca acharia nada. Precisa de `MISSING_PRODUCTS_ALERT_EMAIL` no `.env`;
      sem isso o alerta fica só no log, onde ninguém olha.

## Histórico — plano de lançamento (concluído)

## Semana 1 — a jornada do cliente não pode falhar ✅

- [x] **Testar a jornada do cliente mobile ponta a ponta** — pedido completo
      fechado de verdade (#1FBCEB16), mobile e desktop. Achou e corrigiu:
      zonas de entrega/janelas vazias bloqueando checkout silenciosamente.
- [x] **Testar separação e finalização do pedido sem falhas** — fluxo
      completo com item em falta + substituição + recálculo de preço,
      confirmado até `DELIVERED`. Trilha de auditoria por ator (`PICKER`,
      `DRIVER`) já existe em `order_events`.

## Semana 2 — integração com o ERP

- [x] **Aumentar a frequência do sync do ERP + log de mudanças.** Sync
      incremental de hora em hora + reconciliação de promoções no sync diário.
      Corrigiu um bug real: promoção nunca era removida (`undefined` fazia o
      Prisma ignorar a coluna) — 13 das 31 promoções no ar eram fantasmas.
      Ver [solidcom-api.md](solidcom-api.md).
- [x] **Validar um pedido real na Solidcom via PDV** — pedido de teste
      `cdPedido=2023` (`cdEcomPedido=444447`, 17/08/2026) rastreado do
      storefront até o caixa: separado no app deles, puxado no PDV
      Concentrador, venda fechada e NFC-e real autorizada pela SEFAZ (nº
      201777, série 102, protocolo `233 2619564227 00`). Sinal real de
      "venda fechada" identificado: `EcommerceSolidconStatus` 5→6. Detalhe
      completo no vault: `pipeline/solidcom-dorsal-banco-direto.md`.

## Semana 3 — infraestrutura de produção

HTTPS deixou de ser só polimento: a correção de GPS (posição exata do
aparelho decidindo a zona por polígono, não o centroide do endereço) só
funciona em conexão segura — navegador nenhum entrega geolocalização em HTTP.
Sem isto no ar, todo cliente cai no CEP.

- [x] **Domínio e DNS** — `antenorefilhos.com.br` já existe (compartilhado com
      o sistema da outra loja no domínio raiz). Este sistema usa 5 subdomínios
      próprios: `mercado.`, `admin.`, `api.`, `separacao.`, `entrega.`.
- [x] **Hospedagem escolhida** — Hostinger VPS KVM 2 (2 vCPU/8GB/100GB NVMe),
      contrato curto (preço de renovação sobe bastante depois da promoção).
      Avaliadas Locaweb, KingHost e Magalu Cloud; nenhuma levou vantagem clara
      pro volume de 20 pedidos/dia.
- [x] **Repositório pronto pro deploy** — `docker-compose.prod.yml` (stack
      isolada da de desenvolvimento, sem porta de banco/cache/busca exposta),
      Caddy como proxy com HTTPS automático (Let's Encrypt, sem certbot pra
      manter), backup diário (Postgres + fotos) com envio opcional pra
      armazenamento externo, runbook completo em
      [docs/deploy.md](deploy.md).
- [x] **Achado de segurança corrigido antes de ir pro ar**: o
      `docker-compose.yml` de desenvolvimento publica Postgres (5432) e
      MeiliSearch (7700) direto no host — correto pra testar local, seria uma
      porta de banco de dados aberta na internet em produção. O compose de
      produção não publica nenhuma delas; só o proxy fala com a rede externa.
  Achado relacionado: sem `trust proxy` configurado, todo cliente apareceria
  vindo do mesmo IP assim que o Caddy entrasse — quebraria rate limit e
  qualquer verificação por IP em checkout/pedidos/CRM/LGPD. Corrigido em
  `main.ts` junto com o proxy.
- [x] **Deploy real** — no ar em `179.199.155.81` (Hostinger VPS KVM 2, desde
      a migração de 10/10/2026 — o IP original desta entrada,
      `179.198.122.67`, pertence à VPS já formatada), 5 subdomínios com
      HTTPS automático via Caddy. Estado completo do que está rodando, DNS,
      segredos (só os nomes, nunca os valores) e os bugs achados só neste
      primeiro deploy real: [docs/infraestrutura.md](infraestrutura.md).
- [x] **Recuperação de senha do admin** — não existia mecanismo nenhum antes
      (só reset direto no banco via SSH). Fluxo por e-mail via Resend
      (`/auth/forgot-password` + `/auth/reset-password`, token com hash + 1h
      de validade). Domínio `antenorefilhos.com.br` sendo verificado no Resend
      (DKIM/SPF em subdomínio dedicado, não conflita com o e-mail real da
      empresa) — ver seção 7 de [docs/infraestrutura.md](infraestrutura.md).

## Semana 4 — fechamento

- [x] **Testar no PDV se o separador consegue puxar o pedido pelo código
      exibido.** Homologação física de ponta a ponta em 19/08/2026: pedido
      DAV 102028 aberto no Picking App, bipado e enviado ao caixa; no PDV
      físico da loja o DAV foi importado com sucesso, produtos e preços
      corretos, venda finalizada. Confirma o DAV como código suficiente —
      a alternativa via `numero`/`cdEcomPedido` (ver [CLAUDE.md](../CLAUDE.md))
      fica só como plano B, não é mais necessária.
- [x] **QA final e checklist de lançamento.** Concluído em 19/08/2026 junto
      com a homologação física de ponta a ponta (storefront → picking → PDV).

## Fila (não bloqueiam o lançamento)

- [x] **Auditoria de segurança multi-agente (23 achados ALTA/MEDIA/BAIXA).**
      Corrigida em 19/08/2026 em duas levas (`8a822d1` e `0e4ad34`). Destaques
      ALTA: promoção `FREE_SHIPPING` descontava o frete duas vezes (cobrando
      pedido a menos); race condition no limite de uso de cupom resolvida com
      `recordPromotionUsage` em transação `SERIALIZABLE`; `admin-categories` sem
      `@Roles('admin')` (qualquer cliente criava/edita/apagava categoria); IDOR
      no `crm.controller` (`upsertConsent`/`getLoyalty`/
      `createShoppingList`/`getReorderPayload`), `business.getCustomerContext`
      e `recommendations.getRebuy` sem checagem de posse; `inventory.
      releaseReservation` e edição de admin por admin abertos; scan de item
      pesável no picking agora decodifica GS1 prefixo-2 da etiqueta de balança
      e usa o peso real (não o pedido). MEDIA/BAIXA incluem resiliência do
      `recordPromotionUsage` (não derruba mais o pedido), mimetype validado
      antes de gravar no disco, transição de parada + observação obrigatória
      no Entregue validados no servidor, `startTask` bloqueando dupla separação,
      e vários ajustes de front (CPF mascarado, confirmações, 3 casas decimais
      no picking, dot de frete grátis, z-index). Sem efeito no fluxo real de
      checkout — todas rotas de self-service do cliente já passam pela sessão.
- [x] **Auditar rotas do admin sem `@Throttle` explícito.** Era pior do que a
      suspeita original: 31 dos 36 controllers tinham zero decorator, incluindo
      a integração com o ERP inteira (50 rotas). `RelaxedThrottle()` corrige
      todos; auditoria automatizada (reproduz a lógica real do guard) confirma
      zero rota esquecida sob o bucket de 20/min. Ver [CLAUDE.md](../CLAUDE.md).
- [x] **Trava de divergência de preço no checkout.** `confirmSession()` agora
      compara o `priceSnapshot()` mostrado ao cliente contra o total recalculado
      antes de confirmar; diferença acima de 1 centavo bloqueia com 400 e loga
      `PRICE_DIVERGED`. Testado ao vivo: subiu o preço de um produto no meio de
      uma sessão real — bloqueou, 0 pedidos criados; sem alteração, confirma
      normal. Ver [CLAUDE.md](../CLAUDE.md).
- [x] **Tela de Desempenho da Equipe.** Nova seção Operações > Desempenho:
      separadores (reusa endpoint existente), entregadores (novo endpoint
      agregando rotas/paradas por motorista) e substituições (novo endpoint
      lendo `order_events` e resolvendo o nome de quem trocou). Testado com
      dados reais e em mobile.
- [x] **Checkout rejeitava endereço já confirmado como entregável na Home.**
      `useAddressAutofill` disparava GPS automático toda vez que o checkout
      entrava na etapa de endereço, sobrescrevendo silenciosamente as
      coordenadas já verificadas no modal da Home por uma leitura nova (às
      vezes menos precisa, principalmente no desktop) — jogando o ponto pra
      fora do polígono da zona. Corrigido: GPS automático não dispara mais
      quando já existe uma verificação válida (dentro da área) salva. Ver
      `Checkout.tsx`.
- [x] **Configurar zonas de entrega e janelas de horário reais.**
      - **Zonas de entrega e localidades resolvidas em 20/08/2026**: sistema
        híbrido no backend com suporte a CEPs multi-localidade (ex: `25750-222`
        cobrindo centro e condomínios com taxas de balcão reais via
        `delivery-points.json` seed), seletor de condomínio/localidade em
        sub-modal dedicado no storefront e checkout, e fallback inteligente.
      - **Janelas de horário resolvidas em 18/08/2026**: o cliente escolhe o
        horário no checkout a partir das janelas de funcionamento do admin
        (que já embutem o fechamento antecipado), com 15 min de antecedência
        mínima e sem limite de capacidade — decisão de negócio, não usa a
        máquina de `FulfillmentSlot`. O horário vira `hrCombinada` no ERP.
- [x] **Retirada na loja no site.** O backend já suportava `PICKUP` inteiro
      (checkout, entrega e o `retiraNaLoja` do Solidcom); faltava a opção na
      tela do cliente. Na retirada pula endereço e validação de zona, frete
      zero, e o cliente é avisado no WhatsApp quando o pedido fica pronto.
- [x] **Integração de pedidos com a Solidcom consertada.** Nenhum pedido
      chegava no ERP desde 17/08 (os atingidos eram todos pedidos de teste da
      equipe, mas qualquer pedido real teria falhado igual). Causa: o
      `GravaPedido` deles faz `.Length` em `obs` e nos campos de
      `cliente.endereco` sem checar nulo, e não enviávamos nenhum dos dois.
      No mesmo arco: retry que reenviava payload já falho, número do pedido
      estourando o int32 do cancelamento, e CEP/telefone que nunca gravavam.
      Armadilhas documentadas em [CLAUDE.md](../CLAUDE.md).
- [x] **Notificador Windows reescrito como app Electron + apontado pra produção.**
      Era script Node solto (`node-notifier` + `systray2`), `.env` ainda
      configurado pro Docker local (`localhost:3005`, domínio inexistente
      `@antenor.com.br`) — nunca tinha acompanhado o deploy em produção.
      Agora: app Electron de verdade (tray + painel com lista de pedidos e
      andamento, ancorado no canto da tela ao clicar), autentica com conta
      `separador@antenorefilhos.com.br` (`role=picker`, menor privilégio) e
      aponta pra `https://api.antenorefilhos.com.br`. Testado ao vivo contra
      produção. Ver `Notificador/README.md`.
- [x] **Alerta escalonado no Notificador** (19/08/2026). Antes avisava uma
      vez só e pronto — pedido podia ficar parado sem ninguém perceber.
      Agora escala pela idade real do pedido (`createdAt`, não por quando o
      app viu): verde até 5 min, amarelo de 5 a 10, vermelho depois dos 10 —
      e o vermelho repete a cada 5 min até a separação começar. Som distinto
      por nível. O toast nativo do Windows foi abandonado (aparecia como
      "electron", preto, sem cor e engolindo avisos em sequência): trocado
      por uma janela própria no canto, com fila pra não se atropelarem.
      Lógica isolada em `Notificador/escalation.js` com testes (`npm test`).
- [x] **Instalador do Notificador e pedido agendado sem alerta repetido** (24/12/2026,
      versão 1.2.0). Um único executável instala tudo, sem Node. O agendado avisa
      na chegada e só entra na cobrança 1 h antes do horário.
- [ ] **Notificador em Rust/Tauri, no lugar do Electron.** Motivo: o Electron usa
      ~226 MB de memória. Em aberto por decisão do Jonathan (24/12/2026); exige
      instalar Rust e as ferramentas de compilação do Windows nesta máquina.
- [x] **Integração da Base IBGE CNEFE (Censo 2022) para Geocodificação Local e Reconhecimento de Servidões/Condomínios.**
      Concluído em 20/08/2026 (commit `e417169`). Ingestão oficial dos 158.493 endereços e coordenadas
      porta a porta de Petrópolis (Censo Demográfico 2022) via `scripts/import-ibge-cnefe.ts`.
      Geocodificação reversa local instantânea (< 3ms) no PostgreSQL via `IbgeAddressService.findNearest`,
      rotas `/delivery/ibge/*` e integração inteligente no storefront (`reverseGeocode` com fallback).
      Deploy ativo e validado em produção na VPS Hostinger.

## Concluído antes deste plano

Auditoria visual e de acessibilidade das 4 telas (storefront, admin, picking,
delivery); migração shadcn/ui; decomposição de Home e Checkout; busca com
MeiliSearch e ranking de relevância; auditoria seção a seção do admin (18 telas);
controle de acesso por módulo e permissão granular; importação em massa das fotos
de produto (cobertura de catálogo de 13% para 27%); mapa de zonas de entrega com
raio/retângulo/polígono, busca de endereço e contexto das zonas já cadastradas;
tela de Desempenho da Equipe.

## Fila (não bloqueiam o lançamento) — concluídos

- [x] **Banco de fontes de fotos de produtos.** (31/08/2026) Coleta
      humanizada em 26 mercados, índice por EAN/nome, normalização mínima de
      800×800 e publicação controlada; 3.584 imagens novas foram sincronizadas
      para os uploads da VPS. Casos sem fonte permanecem separados para revisão.

- [x] **Ferramenta de casamento automático de fotos por nome.** O import em
      massa original foi um script avulso; virou ferramenta reutilizável em
      `sistema/backend/scripts/match-photos.ts` (`npm run photos:match -- <pasta>`).
      Casa por EAN exato no nome do arquivo ou por similaridade de nome
      (Jaccard + razão de sequência, limiar 0.86 com margem de 0.05); roda em
      dry-run por padrão e só grava com `--apply`. Ambíguos caem em
      `photo_match_review.csv` em vez de aplicar errado. Testado com fotos
      reais (match por EAN, match fuzzy abaixo do limiar indo pra revisão,
      e gravação real via `--apply`).
