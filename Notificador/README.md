# Notificador de Pedidos — Windows

App Electron que roda em segundo plano no Windows: icone na bandeja, toast
sempre que existirem pedidos novos ou pendentes de separacao, e um painel
(clique no icone) com a lista dos ultimos pedidos e o andamento de cada um.

## Comportamento

- Polling a cada **1 minuto** na API do backend
- Clique no icone da bandeja abre um painel ancorado no canto da tela com os
  ultimos pedidos, nome do cliente, status traduzido, itens e total —
  atualiza sozinho a cada poll, fecha ao perder foco
  (clique com o botao direito abre o menu: Ver pedidos / Verificar agora / Sair)
- Roda sem janela de console
- Inicia automaticamente com o Windows (chave Run do usuario)

### Alerta escalonado por tempo de espera

Todo pedido que ainda **nao entrou em separacao** (`PENDING`, `CONFIRMED` ou
`PICKING_PENDING`) escala de nivel conforme envelhece. O alerta so silencia
quando a separacao comeca de fato (status vira `PICKING`).

| Idade do pedido | Nivel | Cor | Som | Tempo na tela |
|---|---|---|---|---|
| 0–5 min | **NOVO** | verde | Notify Messaging | 6s |
| 5–10 min | **ATENCAO** | amarelo | Exclamation | 9s |
| 10 min+ | **CRITICO** | vermelho (pulsando) | Critical Stop | 14s |

- **So avisa com a loja aberta** (horario cadastrado no admin, com feriados). O
  pedido que chega com a loja fechada avisa na abertura.
- **Pedido agendado** avisa uma vez quando chega (AGENDADO, azul, com o
  horario marcado) e fica quieto ate 1 h antes do horario. Ai a contagem comeca
  do zero e escala igual a tabela acima.
- **CRITICO se repete a cada 5 minutos** ate a separacao comecar. Os outros
  niveis avisam so uma vez (na entrada do nivel).
- A idade conta do `createdAt` **real do pedido**, nao de quando o notificador
  viu: se o PC ficou desligado e o pedido tem 40 min, ele ja abre em vermelho.
- Um aviso por nivel, nao um por pedido — 3 pedidos criticos = 1 aviso
  agrupado, nao 3 janelas.
- Avisos entram numa **fila**: aparecem um de cada vez, nao se atropelam.
- Clicar na notificacao abre o painel.
- No painel os pedidos aguardando vem primeiro, do mais antigo pro mais novo
  (o mais atrasado no topo).

Pra conferir os 3 niveis sem esperar um pedido envelhecer: botao direito no
icone da bandeja > **Testar alertas (3 niveis)**.

### Por que a notificacao nao e o toast nativo do Windows

O toast nativo nao aceita cor nem nome de app customizado sem um instalador
que registre o `AppUserModelID` — aparecia como "electron", preto e sem
distincao de nivel. Trocado por uma `BrowserWindow` propria no canto inferior
direito, com CSS proprio (faixa colorida por nivel, o critico pulsando).

Armadilha achada aqui: `transparent: true` combinado com
`focusable: false`/`showInactive()` renderiza **janela invisivel** no Windows
— a janela reporta `isVisible() === true`, o renderer roda sem erro, e nada
aparece na tela. Usar janela opaca com `backgroundColor` (o Windows 11
arredonda as bordas sozinho). Nao voltar pra `transparent: true`.

A logica de niveis vive em `escalation.js` (sem dependencia de Electron, pra
ser testavel). Rodar os testes:

```bash
npm test
```

## Estrutura

```
Notificador/
  main.js            # processo principal Electron: tray, polling, toast, janela
  escalation.js      # niveis de urgencia por tempo de espera (logica pura)
  escalation.test.js # testes da escalonamento (npm test)
  preload.js         # ponte IPC segura (contextBridge) pro painel e notificacao
  renderer/
    index.html       # painel de pedidos
    style.css
    renderer.js
    toast.html       # notificacao propria (substitui o toast do Windows)
    toast.css
    toast.js
  package.json       # dependencia: electron
  .env               # credenciais (gitignored)
  .env.example       # template de credenciais
  build/              # icone, ajustes do instalador e checagem do .env
```

## Instalação num PC (PDV, separação)

Dois cliques em `Instalar-Notificador-<versão>.exe`. Não precisa de Node, de
`.env` nem de administrador. Ele instala, abre o app, liga o início automático
com o Windows e remove o atalho do instalador antigo (`install.bat`).
Instalar uma versão nova por cima atualiza.

O `.exe` não é assinado: se o SmartScreen aparecer, "Mais informações" →
"Executar assim mesmo". Exige Windows 10 ou mais novo.

**O `.exe` leva o `.env` com as senhas dentro.** Copie por pendrive ou acesso
remoto; nunca suba para o GitHub nem mande por WhatsApp/e-mail.

O log fica no menu do ícone da bandeja, em "Abrir log".

### Gerar o instalador

Com o `.env` preenchido nesta pasta e Node 22.12+:

```bash
npm install
npm run dist
```

Sai em `dist/` (gitignored). Trocou alguma senha do `.env`? Gere de novo e
reinstale nos PCs.

## Uso manual

```bash
npm start
```

## Desinstalar

Configurações do Windows → Aplicativos → Notificador Antenor → Desinstalar.

## Dependencias

- **Node.js 22.12+** (só para desenvolver e gerar o instalador)
- **Electron** — janela, bandeja e notificacoes nativas num so processo

## API

Autentica via `/auth/login` com credenciais do `.env`. Use uma conta
`role=picker` dedicada (menor privilegio — so precisa acessar
`/picker/orders`), nao a conta admin.

## Configuracao (.env)

| Variavel | Descricao | Exemplo |
|---|---|---|
| `NOTIFIER_API_URL` | URL da API | `https://api.antenorefilhos.com.br` (producao) |
| `NOTIFIER_EMAIL` | Email de login (conta picker) | `separador@antenorefilhos.com.br` |
| `NOTIFIER_PASSWORD` | Senha de login | (a mesma senha usada em todo o sistema) |
| `DORSAL_DB_HOST` | SQL Server da loja | `10.13.0.2` |
| `DORSAL_DB_PORT` | Porta | `1433` (padrao) |
| `DORSAL_DB_NAME` | Base | `DORSAL` |
| `DORSAL_DB_USER` | Usuario **somente leitura** | ver abaixo |
| `DORSAL_DB_PASSWORD` | Senha do usuario | (nunca em doc versionada) |

### Gatilho de faturamento do PDV

As quatro variaveis `DORSAL_*` ligam a segunda funcao deste app: **liberar o
pedido pro entregador depois que o PDV fecha a venda**. Sem elas o Notificador
continua funcionando normal, so avisando sobre separacao.

Por que aqui e nao na API: a VPS **nao tem rota** para `10.13.0.2`. E a rede,
nao escolha de arquitetura.

A cada minuto o agente pergunta a nossa API quem esta em `READY_FOR_CHECKOUT`,
consulta no `DORSAL` quais desses DAVs ja tem `hrRegistro` preenchido (o sinal
de venda fechada — 386/386 dos fechados tem, nenhum nao-fechado tem) e avisa a
API. Fila vazia nao abre conexao com o banco deles.

**Use um usuario SQL somente leitura**, nao o `dash`. Este agente so precisa de
`SELECT` em `tbPedido`, e roda num PC de loja — credencial com poder de escrita
ali e risco sem contrapartida. O codigo (`dorsal.js`) nunca escreve.


Sistema em producao na VPS (`https://api.antenorefilhos.com.br`) desde
17/08/2026 — ver [docs/infraestrutura.md](../docs/infraestrutura.md). Rodando
localmente contra o Docker de dev, use `http://localhost:3001`.
