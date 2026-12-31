---
name: retomar
description: Abre a sessão de trabalho — lê o resumo do projeto no vault, os últimos commits, as pendências e a nota do Notificador, e responde curto onde paramos. Use quando o usuário disser "/retomar", "/absorver" (para ele é a mesma coisa), "onde paramos?" ou "vamos continuar" no começo de uma sessão.
---

# /retomar

Só leitura: não altera arquivo, não commita, não publica, não mexe em produção.

Caminhos fixos:
- Repo: `F:\VC.VERSE\PROJETOS\antenor e filhos\pedidos nr\`
- Vault: `E:\_Biblioteca\Notas Obsidian\Antenor e Filhos\`

## O que ler

1. `walkthrough.md` do vault: só as entradas mais recentes (topo).
2. O log mais recente em `logs/` do vault, com atenção ao "Pendente".
3. `git log --oneline -15` e `git status -s`. Commits mais novos que o primeiro
   hash do `versionamento.md` ainda não foram registrados: avise.
4. `features/notificador.md` do vault: versão atual, onde está instalado e
   próxima versão. Se não bater com o `version` de `Notificador/package.json`,
   avise. Não procure essas respostas em outro lugar.
5. `docs/roadmap.md`, seção "Em aberto", e as issues abertas do time `JON` no
   Linear. Se divergirem, o Linear manda no status.

O `CLAUDE.md` já vem carregado; não releia. Arquivo que faltar, diga qual.

## Resposta

Curta, em português, linguagem de loja:
- **Onde paramos:** 1 a 3 linhas.
- **Pendente com você:** decisões que só o Jonathan pode tomar.
- **Pendente comigo:** o que dá para fazer agora.
- **Notificador:** versão e onde está instalado, em uma linha.

Item adiado pelo Jonathan aparece como adiado, sem oferecer de novo.
