import { X, Sparkles, Wrench, Gauge, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export interface ChangelogRelease {
  version: string;
  date: string;
  title: string;
  highlights: Array<{
    type: 'feat' | 'fix' | 'perf' | 'docs';
    description: string;
  }>;
}

export const ADMIN_CHANGELOG: ChangelogRelease[] = [
  {
    version: '1.38.0',
    date: '30/12/2026',
    title: 'Pedido Que Passou no Caixa Sem Sair da Separação',
    highlights: [
      { type: 'feat', description: 'Quando um pedido passa no caixa sem ter sido enviado pelo app, a Visão geral e a lista de pedidos avisam. No pedido, o botão "Vincular ao cupom" confere o cupom no caixa e tira o pedido da separação.' },
      { type: 'fix', description: 'Cupom com desconto em produtos: a observação do pedido e o app de separação agora mostram o desconto que o caixa precisa aplicar no PDV.' },
    ],
  },
  {
    version: '1.37.0',
    date: '30/12/2026',
    title: 'DAV Só Depois de Enviar ao Caixa',
    highlights: [
      { type: 'fix', description: 'No app de separação, e no aviso do computador do caixa, o número do DAV só aparece depois que a separação foi enviada ao caixa. Quem abria antes no PDV cobrava o pedido original.' },
      { type: 'feat', description: 'Junto com o DAV, o app mostra grande o valor que o PDV deve exibir, para conferir antes de cobrar.' },
    ],
  },
  {
    version: '1.36.0',
    date: '30/12/2026',
    title: 'Cancelar Confere o Caixa Antes',
    highlights: [
      { type: 'feat', description: 'Ao cancelar um pedido, o admin consulta o caixa na hora. Se já existe cupom, mostra o número, o valor e a forma de pagamento, e avisa que a venda precisa ser desfeita no caixa.' },
      { type: 'feat', description: 'Pedido só vai para o caixa com o nome de quem separou. Se o app estiver aberto na versão antiga, ele pede para fechar e abrir de novo.' },
      { type: 'feat', description: 'A comissão conta só os pedidos passados no caixa enquanto a chave está ligada. Nada anterior entra na conta.' },
    ],
  },
  {
    version: '1.35.0',
    date: '30/12/2026',
    title: 'Comissão de Quem Separa',
    highlights: [
      { type: 'feat', description: 'Em Separação, o quadro "Comissão" mostra, por mês, quanto cada pessoa separou e a comissão dela sobre o valor do cupom, sem frete. Começa em 0,5%.' },
      { type: 'feat', description: 'O percentual muda por pessoa ou para todos de uma vez. O que já passou no caixa mantém o percentual da época.' },
      { type: 'feat', description: 'A comissão nasce desligada. Ao ligar, o percentual também vai para o cadastro de vendedor no Solidcon.' },
      { type: 'feat', description: 'Pedido sem o nome de quem separou aparece à parte, para ninguém ficar sem a comissão.' },
    ],
  },
  {
    version: '1.34.0',
    date: '30/12/2026',
    title: 'Separador Novo Já Nasce no Solidcon',
    highlights: [
      { type: 'feat', description: 'Ao incluir alguém em "Quem separa", o vendedor é criado no Solidcon junto, sem digitar código. Se o Solidcon estiver fora do ar, a pessoa já pode separar, e o botão "Criar no Solidcon" completa depois.' },
    ],
  },
  {
    version: '1.33.0',
    date: '30/12/2026',
    title: 'Quem Separou Também no Solidcon',
    highlights: [
      { type: 'feat', description: 'Em Separação, "Quem separa" aceita o código de vendedor de cada pessoa. Com o código preenchido, o pedido chega ao Solidcon com o nome de quem separou no campo Vendedor.' },
    ],
  },
  {
    version: '1.32.0',
    date: '30/12/2026',
    title: 'Quem Separou Cada Pedido',
    highlights: [
      { type: 'feat', description: 'O app de separação pergunta quem vai separar antes de começar. O nome aparece no pedido, na lista, no histórico e no desempenho da equipe.' },
      { type: 'feat', description: 'Em Separação, o quadro "Quem separa" cuida dos nomes: incluir, renomear, ocultar do app ou apagar. Os pedidos já separados guardam o nome.' },
      { type: 'feat', description: 'O pedido abre com um resumo do que saiu do combinado: item em falta, troca e diferença no cupom.' },
      { type: 'feat', description: 'Produto trocado no caixa aparece em uma linha só, com a diferença de valor.' },
      { type: 'feat', description: 'Botão "Conferido": depois de olhar a diferença do cupom, o aviso sai da lista. Se o valor mudar, ele volta.' },
    ],
  },
  {
    version: '1.31.0',
    date: '30/12/2026',
    title: 'Tela do Pedido Mais Clara, com o Tempo de Cada Etapa',
    highlights: [
      { type: 'feat', description: 'O pedido mostra quanto tempo levou para ser concluído e a hora de cada etapa: espera, separação, caixa e entrega. Se a entrega foi marcada muito depois do cupom, a tela avisa. Na lista, cada pedido concluído também mostra o tempo.' },
      { type: 'feat', description: 'Os itens vêm separados por situação: em falta, trocas, incluídos depois do pedido, a separar e separados.' },
      { type: 'feat', description: 'Valores, cupom do caixa, pagamento, cliente e entrega ficam cada um no seu quadro. O histórico agrupa os registros de item e mostra o nome de quem fez.' },
      { type: 'fix', description: 'O cupom agora é comparado com o que foi separado, não com o pedido original. Peso ajustado e item em falta não viram mais aviso falso; quando algo está diferente de verdade, a tela diz qual item e quanto, inclusive quando o item foi cancelado no caixa.' },
      { type: 'fix', description: 'Pedido em vale-alimentação aparecia como "Dinheiro" na correção de pagamento, e não dava para filtrar por essa forma.' },
    ],
  },
  {
    version: '1.30.0',
    date: '30/12/2026',
    title: 'Do Pedido Direto para o Cadastro do Produto',
    highlights: [
      { type: 'feat', description: 'Na tela do pedido, clique na foto ou no nome de um item para abrir o cadastro do produto. Dá para trocar foto, nome, categoria e visibilidade ali mesmo; ao fechar, você volta para o pedido.' },
    ],
  },
  {
    version: '1.29.2',
    date: '28/12/2026',
    title: 'O Ajuste da Separação Não se Perde Mais no Caminho do Caixa',
    highlights: [
      { type: 'fix', description: 'Se a conexão com o caixa falhar quando o pedido é enviado, o sistema tenta de novo a cada minuto até os pesos, faltas e trocas chegarem. Antes tentava uma vez só, e o caixa podia cobrar item em falta.' },
      { type: 'feat', description: 'Enquanto o ajuste não chega, o app de separação mostra "Espere para passar no caixa". Se demorar, vem um aviso no Telegram, e outro quando chegar. Se o cupom sair antes, o app pede para conferir.' },
      { type: 'fix', description: 'Item marcado em falta sai do total do pedido na hora. Em alguns pedidos o valor dele continuava somado.' },
    ],
  },
  {
    version: '1.29.1',
    date: '28/12/2026',
    title: 'Código no Spam? O Site Diz Onde Procurar',
    highlights: [
      { type: 'fix', description: 'Depois de mandar o código para entrar, o site mostra em destaque a pasta onde ele pode ter caído: "Lixo Eletrônico" para quem usa Hotmail, Live ou Outlook, e "Spam" nos outros.' },
    ],
  },
  {
    version: '1.29.0',
    date: '26/12/2026',
    title: 'Esqueceu a Senha? O Cliente Entra com um Código',
    highlights: [
      { type: 'feat', description: 'No lugar do link por e-mail, o cliente recebe um código de 6 números, digita na mesma tela e já entra. Criar senha nova virou opcional. Funciona também no fechamento da compra, sem sair do carrinho.' },
      { type: 'feat', description: 'O site mostra para qual e-mail mandou (fa•••@gmail.com). Se não achar a conta, ou se ela não tiver e-mail, avisa na hora e oferece o WhatsApp da loja.' },
      { type: 'feat', description: 'O link de senha gerado em Clientes agora vale 24 horas (antes, 1 hora), e o cliente já entra ao salvar a senha. Envie sempre pelo botão do WhatsApp do cadastro, que vai para o número do próprio cliente.' },
      { type: 'fix', description: 'Os e-mails de recuperação de senha não estavam saindo. Voltaram a funcionar e, se pararem de novo, chega um aviso no Telegram.' },
    ],
  },
  {
    version: '1.28.0',
    date: '24/12/2026',
    title: 'Cliente Entra na Loja com a Conta Google',
    highlights: [
      { type: 'feat', description: 'Botão "Continuar com o Google" nas telas de entrar, de criar conta e no fechamento da compra. No primeiro acesso o cliente completa CPF e WhatsApp; depois é só um toque, sem senha para lembrar.' },
      { type: 'feat', description: 'Quem já tem cadastro com o mesmo Gmail entra direto na conta de sempre, com pedidos e endereços. Em outros casos o site pede a senha uma vez, por segurança.' },
      { type: 'docs', description: 'Dentro do Instagram e do Facebook o botão não aparece, porque o Google não permite esse login ali. O login com senha continua igual.' },
    ],
  },
  {
    version: '1.27.6',
    date: '24/12/2026',
    title: 'Cupom Já Usado não Trava Mais a Compra',
    highlights: [
      { type: 'fix', description: 'Quando o cupom guardado no carrinho não vale mais para o cliente (já usado, vencido ou só para a primeira compra), o site tira o cupom sozinho, explica com um aviso gentil e deixa a compra seguir. Antes o cliente ficava preso na etapa de entrega.' },
      { type: 'fix', description: 'Com o cliente logado, o carrinho já avisa na hora se o cupom foi usado, sem esperar o fechamento.' },
      { type: 'fix', description: 'A carga completa do catálogo espera mais tempo pela resposta do ERP, para não ser interrompida quando ele está lento.' },
    ],
  },
  {
    version: '1.27.5',
    date: '24/12/2026',
    title: 'Avisos de Separação só com a Loja Aberta',
    highlights: [
      { type: 'fix', description: 'Os avisos de pedido para a equipe só saem com a loja aberta, pelo Horário de entrega cadastrado (inclui domingos, feriados e datas especiais). Pedido feito à noite, ou agendado para o começo do dia, avisa na abertura.' },
      { type: 'fix', description: 'A atualização completa do catálogo (4 vezes ao dia) não é mais pulada quando cai junto com a de hora em hora.' },
    ],
  },
  {
    version: '1.27.4',
    date: '24/12/2026',
    title: 'Abrir Pedido sem Iniciar a Separação',
    highlights: [
      { type: 'feat', description: 'No app de separação, abrir um pedido agora serve só para conferir. A separação começa quando o primeiro item é separado, marcado em falta, trocado ou incluído, e só aí o cliente recebe o aviso de que o pedido está sendo separado.' },
      { type: 'fix', description: 'O aviso "Novo pedido para separar" no celular da equipe agora chega na hora em que o pedido entra. Antes só saía quando alguém abria o pedido.' },
      { type: 'feat', description: 'O app de separação agora mostra quando o pedido é agendado, com o dia e a hora marcados e a partir de quando separar (1 hora antes). O aviso no celular da equipe traz o horário e se repete 1 hora antes.' },
      { type: 'fix', description: 'O Notificador do computador não fica mais alertando sem parar por pedido agendado: avisa uma vez quando chega e só volta a cobrar 1 hora antes do horário marcado.' },
    ],
  },
  {
    version: '1.27.3',
    date: '23/12/2026',
    title: 'Aviso do Encarte no Banner',
    highlights: [
      { type: 'fix', description: 'Depois de salvar um banner ligado a um encarte, o formulário passava a avisar "Encarte ainda não sincronizado" mesmo com o encarte já sincronizado, e liberava o agendamento manual sem necessidade. Agora o aviso reflete o estado real do encarte também logo após salvar.' },
    ],
  },
  {
    version: '1.27.2',
    date: '23/12/2026',
    title: 'Banner Só com a Imagem e Troca de Foto',
    highlights: [
      { type: 'feat', description: 'Banner cuja arte já traz o texto escrito agora pode ficar só com a imagem: deixando título, descrição, selo e botão vazios, a loja mostra a foto inteira, sem escurecer e sem repetir o nome do banner, e a imagem toda vira o link. Vale para o carrossel do topo e para os banners intercalados. O nome do banner continua obrigatório, mas só serve para você achá-lo na lista.' },
      { type: 'fix', description: 'Os cliques no botão dos banners do carrossel do topo não estavam sendo contados; agora entram na contagem do painel.' },
      { type: 'fix', description: 'Ao trocar a foto de um banner que ainda não tinha foto para celular, o painel dava "Erro interno do servidor" e não salvava. Agora salva normalmente. A foto antiga também só é apagada depois que a nova foi gravada, para o banner nunca ficar no ar com a imagem quebrada.' },
    ],
  },
  {
    version: '1.27.1',
    date: '04/12/2026',
    title: 'Sininho da Loja Abre o Produto',
    highlights: [
      { type: 'fix', description: 'Na loja, ao tocar numa notificação dentro do sininho, o cliente agora vai direto para o produto (ou encarte, ou pedido) do aviso, igual ao toque na notificação do navegador. Antes ela só ficava marcada como lida.' },
    ],
  },
  {
    version: '1.27.0',
    date: '02/12/2026',
    title: 'Voltar para o Site',
    highlights: [
      { type: 'feat', description: 'Produto que saiu do site por falta de venda recente, mas que a loja ainda tem (um espumante de giro lento, por exemplo), agora tem o botão "Voltar para o site" na tela do produto, com prazo de 30, 60 ou 90 dias. Ele aparece enquanto houver saldo no ERP, com preço e saldo sempre atuais, e passado o prazo volta à regra normal. Dá para desfazer a qualquer hora.' },
      { type: 'fix', description: 'O aviso diário de conferência do Google deixou de reclamar do mapa do site (sitemap) por causa dos produtos que a API tirou de propósito.' },
    ],
  },
  {
    version: '1.26.2',
    date: '14/11/2026',
    title: 'Modo Escuro Liberado',
    highlights: [
      { type: 'feat', description: 'O painel agora abre no modo Automático: se o computador ou o celular estiver no modo escuro, o painel já abre escuro. Quem preferir pode escolher Claro ou Escuro no botão de sol, lua ou tela no topo, e quem já tinha escolhido continua com a escolha.' },
    ],
  },
  {
    version: '1.26.1',
    date: '13/11/2026',
    title: 'Ajustes no Modo Escuro',
    highlights: [
      { type: 'fix', description: 'No modo escuro, os interruptores ligados (banners, vitrines, departamentos, taxas e outros) sumiam no fundo escuro; agora aparecem claros quando ligados. Os botões escuros ganharam um cinza mais claro para se destacar, e os textos de apoio ficaram mais fáceis de ler.' },
    ],
  },
  {
    version: '1.26.0',
    date: '13/11/2026',
    title: 'Modo Escuro no Painel',
    highlights: [
      { type: 'feat', description: 'O painel ganhou o modo escuro, para trabalhar à noite sem cansar a vista. Um botão novo no topo (ícone de sol, lua ou tela) alterna entre Automático (segue o aparelho), Claro e Escuro, e a escolha fica salva neste navegador.' },
      { type: 'feat', description: 'Está em teste: por enquanto o painel continua abrindo no claro para todo mundo, e o escuro só aparece para quem apertar o botão. Se alguma tela ficar ruim de ler no escuro, avise para a gente ajustar.' },
    ],
  },
  {
    version: '1.25.2',
    date: '13/11/2026',
    title: 'Avisos do Telegram Mais Amigáveis',
    highlights: [
      { type: 'feat', description: 'Os avisos do robô no Telegram ficaram mais simples e amigáveis: o resumo da manhã cumprimenta e diz de cara se está tudo certo ou o que precisa de atenção, o aviso de produto que sumiu da vitrine explica o que fazer, e os avisos do backup dizem o que aconteceu com a cópia e se algo se perdeu.' },
      { type: 'feat', description: 'O site passou a registrar visitas, produtos vistos e compras para medir os anúncios do Facebook e do Instagram (Meta Pixel da NOVA REAL).' },
    ],
  },
  {
    version: '1.25.1',
    date: '12/11/2026',
    title: 'Foto Trocada Aparece em Todo Lugar',
    highlights: [
      { type: 'fix', description: 'Ao trocar a foto de um produto, algumas listagens do site (busca, vitrines, cards) podiam continuar mostrando a foto antiga, enquanto o cadastro e a tela do produto já mostravam a nova. A miniatura agora sempre acompanha a foto atual, e a limpeza do cache também cobre as telas do admin e o app de separação.' },
    ],
  },
  {
    version: '1.25.0',
    date: '11/11/2026',
    title: 'Motivo do Frete Grátis, Pedidos por Produto e Troca Certa',
    highlights: [
      { type: 'feat', description: 'O detalhe do pedido agora diz por que o frete saiu grátis: primeiro pedido do cliente ou valor mínimo atingido (com o valor). O app de separação também mostra "Frete grátis: pedido acima de R$ X".' },
      { type: 'feat', description: 'No painel de um produto, o botão "Ver pedidos" mostra em quais pedidos ele foi vendido; clicar abre o pedido completo.' },
      { type: 'feat', description: 'O app de separação passou a mostrar o preço de cada item na tela de separação.' },
      { type: 'feat', description: 'Confirmação de idade (+18) para bebida alcoólica e tabacaria: em Departamentos, cada categoria ganhou o botão "+18" para exigir a confirmação (itens sem álcool, como cerveja sem álcool, ficam de fora sozinhos). O site esconde o preço e trava o carrinho até o cliente confirmar, o pedido guarda a confirmação e o app de entrega avisa o entregador para conferir a idade de quem recebe.' },
      { type: 'fix', description: 'A mensagem de troca enviada pelo WhatsApp podia descontar o item que faltou duas vezes e mostrar um total menor que o real ("sem a troca" e "com a troca"). Agora o total sai certo em qualquer ordem de separação.' },
    ],
  },
  {
    version: '1.24.0',
    date: '22/10/2026',
    title: 'Antifraude Bloqueia Sozinho, Giro de Produto e Mais',
    highlights: [
      { type: 'feat', description: 'Antifraude agora bloqueia sozinho: aparelho que tenta contornar um bloqueio (CPF, WhatsApp ou e-mail novo) é bloqueado na hora por até 30 dias, e 3 ou mais contas usando o mesmo aparelho numa semana também travam sozinhas por até 15 dias. A tela mostra o motivo exato de cada bloqueio automático, com botão pra liberar antes do prazo.' },
      { type: 'feat', description: 'Novo relatório em Catálogo > Giro de Produto: o que vendeu, quanto e há quanto tempo não vende — pra ajudar a decidir o que empurrar ou tirar do mix.' },
      { type: 'feat', description: 'Ocultar um produto agora aceita prazo (7, 15, 30 dias ou data livre) — volta sozinho a seguir a API quando vencer, sem precisar lembrar de reativar.' },
      { type: 'feat', description: 'Catálogo ganhou monitor automático: quando um produto some do site sem explicação, chega um aviso no Telegram.' },
      { type: 'feat', description: 'Botão "Reindexar busca" na tela de Catálogo, pra atualizar a busca na hora sem esperar o próximo sync.' },
      { type: 'fix', description: 'Mensagem de troca enviada pelo WhatsApp mostrava o total errado quando algum item faltava — corrigido.' },
      { type: 'feat', description: 'Pedido cancelado no caixa agora é detectado automaticamente pelo site, sem precisar mexer manualmente — evita separador ou entregador trabalhando em pedido já cancelado.' },
    ],
  },
  {
    version: '1.23.1',
    date: '16/10/2026',
    title: 'Editar Área no Mapa Não Trava Mais',
    highlights: [
      { type: 'fix', description: 'Em Taxas de Entrega > Áreas no mapa, arrastar um ponto para ajustar uma área e salvar dava erro na tela. Agora funciona normalmente.' },
    ],
  },
  {
    version: '1.23.0',
    date: '16/10/2026',
    title: 'Antifraude Mostra Quem Tenta, e Período por Calendário',
    highlights: [
      { type: 'feat', description: 'Na tela Antifraude, cada tentativa bloqueada agora mostra o que a pessoa tentou: qual CPF, WhatsApp ou aparelho bateu no bloqueio, o que ela submeteu de novo e o IP usado. Antes só dizia "alguém tentou", sem dar pra saber quem.' },
      { type: 'feat', description: 'Visão Geral e Antifraude ganharam a opção "Personalizado": escolha qualquer período no calendário, não só Hoje/7 dias/30 dias.' },
    ],
  },
  {
    version: '1.22.0',
    date: '16/10/2026',
    title: 'Cliente Pode Excluir a Própria Conta',
    highlights: [
      { type: 'feat', description: 'Direito que a política de privacidade já prometia, agora de verdade: em Minha conta > Meus dados, o cliente encontra "Excluir minha conta". Nome, CPF, WhatsApp e e-mail saem do cadastro; endereços, listas de compra e fidelidade são apagados. O histórico de pedidos continua — é a nota fiscal dele, e a lei exige guardar.' },
      { type: 'feat', description: 'No painel do cliente (tela Clientes), novo botão "Excluir conta (LGPD)" para quem preferir pedir pela loja em vez de fazer pelo site.' },
    ],
  },
  {
    version: '1.21.7',
    date: '11/10/2026',
    title: 'Banners Mais Caprichados',
    highlights: [
      { type: 'fix', description: 'No banner principal da Home (o carrossel do topo), selo, título e sombra agora ficam alinhados e proporcionais certinho nos quatro cantos — antes o selo ficava um pouco deslocado e a sombra cortava de forma esquisita.' },
      { type: 'fix', description: 'Quando você alinha o conteúdo de um banner à direita, o selo (tipo "Pra hoje") agora acompanha pro mesmo lado — antes ficava sempre preso à esquerda, mesmo escolhendo direita.' },
      { type: 'fix', description: 'Banners com título mais comprido, nos intercalados e no topo das páginas de categoria, não cortam mais o texto de forma feia no meio da linha.' },
      { type: 'fix', description: 'Na tela de Banners, clicar em "Salvar" não fecha mais a janela de edição — dá pra continuar ajustando e conferir o resultado sem precisar reabrir.' },
    ],
  },
  {
    version: '1.21.6',
    date: '08/10/2026',
    title: 'Garrafas com Zoom na Página da Adega',
    highlights: [
      { type: 'feat', description: 'Na página da Adega, o card do vinho ficou mais vertical e a foto da garrafa agora aparece com zoom, aproveitando o espaço: a garrafa fica bem maior e mais elegante, sem cortar nem distorcer o arquivo original. Medido em 36 fotos: a garrafa nunca ocupa mais de 27% da largura da foto, então o recorte do zoom só tira o excesso de fundo branco ao redor, com boa folga de sobra.' },
    ],
  },
  {
    version: '1.21.5',
    date: '08/10/2026',
    title: 'Mensagem das Trocas em Lista',
    highlights: [
      { type: 'fix', description: 'Na mensagem das trocas pelo WhatsApp, os itens que faltaram e as trocas aparecem em lista com marcador; cada troca traz produto e preço em negrito e o item que ela substitui em letra diferente, na mesma linha. O link de Minha conta fica numa linha própria.' },
    ],
  },
  {
    version: '1.21.4',
    date: '08/10/2026',
    title: 'Fotos de Banner e Receita no Tamanho Certo',
    highlights: [
      { type: 'fix', description: 'Banners e fotos de receita enviados pelo admin agora chegam ao cliente no tamanho em que aparecem: o servidor gera e guarda versões menores na primeira visita. Uma foto de receita caiu de 156 KB para 46 KB no card, e o banner principal de 244 KB para 66 KB no celular. Vale também para as imagens já enviadas; nada muda no jeito de cadastrar.' },
    ],
  },
  {
    version: '1.21.3',
    date: '08/10/2026',
    title: 'Home Mais Rápida',
    highlights: [
      { type: 'fix', description: 'A Home não espera mais a lista de produtos para aparecer: topo, departamentos e banner surgem na hora, e só as vitrines mostram o carregamento.' },
      { type: 'fix', description: 'Vitrines inteligentes: a AntenorApi passou a levar cerca de 23 segundos para responder, e depois de cada atualização do sistema a Home ficava esse tempo esperando. Agora as vitrines são preparadas assim que o sistema sobe e a Home nunca espera mais de 2,5 segundos; se elas ainda não estiverem prontas, a loja mostra as vitrines montadas pelo próprio site.' },
      { type: 'fix', description: 'Departamentos, lista de produtos e ofertas ficam guardados por alguns segundos no servidor: de mais de 1,3 s por pedido caíram para menos de 0,15 s.' },
      { type: 'fix', description: 'Imagens mais leves: banners do celular na largura da tela (800 px em vez de 1600 px), logo de 75 KB para 5 KB e ícone animado do Promo carregando parado primeiro e animando depois que a página termina.' },
    ],
  },
  {
    version: '1.21.2',
    date: '08/10/2026',
    title: 'Tela de Busca Direto nos Produtos',
    highlights: [
      { type: 'fix', description: 'A tela de busca do site (Mercado) abre com a linha de departamentos igual à da Home e os produtos logo abaixo. As buscas recentes e populares, que ocupavam a tela inteira, agora aparecem só quando o cliente toca no campo de busca, junto com as sugestões enquanto ele digita.' },
    ],
  },
  {
    version: '1.21.1',
    date: '08/10/2026',
    title: 'Busca do Separador por Palavras',
    highlights: [
      { type: 'fix', description: 'No app de separação, a busca para incluir ou trocar produto aceita as palavras em qualquer ordem e sem acento: \"arroz tio joao\" já acha o \"Arroz Branco Tipo 1 Longo Fino Tio João Pacote 1kg\". Antes era preciso digitar o nome igual ao cadastro. O produto mais provável vem primeiro.' },
    ],
  },
  {
    version: '1.21.0',
    date: '08/10/2026',
    title: 'Endereços do Site em Português',
    highlights: [
      { type: 'feat', description: 'As páginas do site ganharam endereço em português: /carrinho, /finalizar-compra, /entrar, /cadastro, /minha-conta e /acesso-negado. Os endereços antigos (/cart, /checkout, /login, /register, /account) continuam funcionando e levam para a página nova, com o cupom, o destino depois do login e a aba da conta. Banners e avisos já enviados não quebram.' },
      { type: 'fix', description: 'O lembrete de carrinho esquecido (aviso no celular e WhatsApp) agora abre /carrinho.' },
    ],
  },
  {
    version: '1.20.1',
    date: '08/10/2026',
    title: 'Mensagem das Trocas Mais Limpa e Minha Conta em Português',
    highlights: [
      { type: 'fix', description: 'Na mensagem das trocas, cada troca ocupa uma linha só, com o produto e o preço em negrito e o item que ela substitui logo depois (\"Arroz Camil 1kg R$ 7,49 no lugar de Arroz Tio João 1kg\"). Sem número na frente, que parecia quantidade, e sem hífen antes do preço.' },
      { type: 'fix', description: 'O endereço da conta do cliente agora é /minha-conta. Links e avisos antigos com /account continuam funcionando e abrem a página nova.' },
    ],
  },
  {
    version: '1.20.0',
    date: '08/10/2026',
    title: 'Cliente Escolhe as Trocas pelo Site',
    highlights: [
      { type: 'feat', description: 'O cliente agora escolhe as trocas sugeridas também pelo site, em Minha conta: vê o produto que faltou, a troca com foto e preço, o total com e sem as trocas e toca em \"Quero a troca\" ou \"Não quero\". A resposta vale nos dois caminhos: se ele responder pelo site, o app de separação se atualiza sozinho e avisa o separador; se responder no WhatsApp, o separador registra como antes.' },
      { type: 'feat', description: 'Mensagem das trocas no WhatsApp com texto novo: \"Maria, durante a separação do seu pedido 102130 não encontramos os seguintes itens...\", cada troca com o preço e o item que ela substitui, os totais com e sem as trocas e o link de Minha conta.' },
      { type: 'fix', description: 'A lista do app de separação mostrava \"WAITING_CUSTOMER_SUBSTITUTION\" enquanto o cliente decidia. Agora mostra \"Esperando o cliente\".' },
      { type: 'fix', description: 'Reabrir no app de separação um pedido que espera o cliente mandava de novo o aviso \"pedido sendo separado\" para ele. Não manda mais.' },
      { type: 'fix', description: 'Em Minha conta, o pedido mostra o que ficou em falta e o que foi trocado, e peso abaixo de 1 kg aparece em gramas.' },
    ],
  },
  {
    version: '1.19.0',
    date: '08/10/2026',
    title: 'Separação: Faltante e Troca em Um Toque, Peso em Gramas',
    highlights: [
      { type: 'feat', description: 'Cada item do app de separação tem dois botões: \"Faltante\" (não tem e pronto) e \"Substituir\" (marca a falta e já abre a busca do produto para sugerir). Antes era preciso escrever um motivo e depois descer a tela para sugerir a troca.' },
      { type: 'feat', description: 'O próximo passo fica sempre numa barra embaixo da tela: falta separar, enviar as trocas ao cliente, esperar a resposta e, por fim, revisar e enviar ao caixa. As trocas são enviadas no fim da separação, não mais no topo.' },
      { type: 'feat', description: 'Peso em gramas: o separador vê \"220 gramas\" em vez de \"0,22 kg\" (acima de 1 kg, \"1 quilo e 588 gramas\"), junto do jeito que sai na etiqueta da balança (0,220 kg).' },
      { type: 'feat', description: 'Tela de peso: o separador digita o número da etiqueta (\"0,268\") ou em gramas (\"268\"), confere por extenso o que o app entendeu e é avisado se o peso ficou muito longe do pedido. Ao ler a etiqueta pela câmera, o peso já vem preenchido. É esse peso que vai para o DAV no caixa.' },
      { type: 'fix', description: 'Incluir item ou sugerir troca de produto de peso agora pede o peso (antes só dava 1, 2, 3 kg). Na mensagem do WhatsApp, peso abaixo de 1 kg sai em gramas.' },
    ],
  },
  {
    version: '1.18.0',
    date: '08/10/2026',
    title: 'Checkout Sem Gargalos e Cards Mais Claros',
    highlights: [
      { type: 'feat', description: 'Checkout refeito para o celular: etapas no topo, total e botão sempre visíveis embaixo, pagamento em cartões, troco em botões e confirmação com \"Acompanhar pedido\".' },
      { type: 'feat', description: 'Se o cliente digita WhatsApp ou CPF de uma conta que já tem senha, o login abre ali mesmo e o pedido continua de onde estava. Antes ele só descobria no \"Finalizar\", com o aviso lá no topo da página.' },
      { type: 'feat', description: 'Cliente logado escolhe entre os endereços salvos, e a taxa de entrega aparece na hora.' },
      { type: 'fix', description: 'Avisos do checkout agora aparecem colados no botão, onde o cliente está, e a tela leva até o campo com problema. Mensagens com acento e em português claro.' },
      { type: 'fix', description: 'Quem escolhia a localidade e depois digitava o número da casa tinha que escolher a localidade de novo. Agora a escolha só muda se o CEP mudar.' },
      { type: 'fix', description: 'Cards de produto mostram o tamanho da embalagem e o preço por kg ou litro numa linha própria (ex.: \"500 g · R$ 59,80/kg\"): o Café Pilão 250 g e o 500 g ficavam iguais com o nome cortado.' },
      { type: 'fix', description: 'No Mercado, os departamentos viraram uma linha que desliza no celular, e o botão de voltar ao topo não cobre mais o \"Ver carrinho\".' },
    ],
  },
  {
    version: '1.17.0',
    date: '08/10/2026',
    title: 'Troca Sugerida pelo WhatsApp e Separação Mais Clara',
    highlights: [
      { type: 'feat', description: 'Troca sugerida pelo WhatsApp: quando falta um item que o cliente aceita trocar, o separador sugere o produto que tem na gôndola (lendo o código ou buscando), termina o resto e manda tudo de uma vez pelo WhatsApp da loja. A mensagem já sai pronta, com o que faltou, as trocas com preço e o total com e sem elas. O separador toca na resposta do cliente (aceitou ou recusou); sem resposta em 15 minutos, segue sem as trocas. O pedido só vai para o caixa depois disso.' },
      { type: 'feat', description: 'App de separação e detalhe do pedido mostram a foto e o EAN de cada item e como ele foi separado: código lido pela câmera, EAN digitado ou marcado sem ler o código.' },
      { type: 'feat', description: 'Item que não estava no pedido aparece como \"Incluído pelo separador\", e o substituto de uma troca mostra de qual item veio.' },
      { type: 'feat', description: 'A diferença entre o que o cliente aprovou e o valor final agora vem explicada por motivo (itens em falta, trocas, peso, quantidade, itens incluídos, frete e desconto), no fim do pedido no app e no detalhe do pedido no painel.' },
      { type: 'feat', description: 'Endereço de entrega, com link do mapa, junto do pagamento e da taxa no app de separação.' },
      { type: 'feat', description: 'Produto cortado na separação com estoque zerado sai do site na hora e volta sozinho quando vender no caixa ou entrar mercadoria, mesmo no mesmo dia. Corte de produto com estoque fica no site com aviso de repor a gôndola.' },
      { type: 'fix', description: 'Pedido com item em falta ficava \"aguardando o cliente\" sem ninguém falar com ele. Agora só fica assim quando as trocas são enviadas.' },
      { type: 'fix', description: 'Todo pedido com item cortado aparecia como \"Cupom diferente do pedido\", com itens que foram cobrados marcados como não cobrados. A conferência agora espera o caixa terminar de registrar o cupom.' },
      { type: 'fix', description: 'Categoria de 2.427 produtos corrigida no cadastro (ex.: fígado e filé de frango saíram de Bovinos, chã bovino saiu de Chás, salmão foi para Peixes).' },
    ],
  },
  {
    version: '1.16.0',
    date: '07/10/2026',
    title: 'Loja Refeita Página a Página, no Padrão dos Apps de Supermercado',
    highlights: [
      { type: 'feat', description: 'Página do produto: botão de comprar já na primeira tela do celular, barra de compra fixa embaixo com quantidade e total, preço \"de/por\" com a validade da oferta, preço por kg/L e \"Compre junto\" logo depois do preço. Vinho mantém a escolha de 1 garrafa, meia caixa (6) ou caixa (12).' },
      { type: 'feat', description: 'Página inicial, Mercado, Ofertas e Adega refeitas para o celular: busca e departamentos no topo, ordenar e filtrar numa folha que sobe da tela, \"só ofertas\", seções do departamento, ofertas agrupadas por encarte com a validade e o aviso de ofertas no celular.' },
      { type: 'feat', description: 'Carrinho confere preço e disponibilidade ao abrir: avisa o que mudou de preço, separa o que acabou (com sugestões no lugar) e não deixa fechar o pedido com item indisponível sem o cliente decidir.' },
      { type: 'feat', description: 'Minha conta refeita: pedido em andamento acompanhado passo a passo, \"comprar de novo\" que acerta peso e pula o que acabou, endereço com busca pelo CEP e a taxa de entrega, e o cliente edita nome, e-mail, WhatsApp e senha sozinho.' },
      { type: 'feat', description: 'Receitas: a lista de ingredientes da loja vem marcada com o total (\"Colocar 8 itens · R$ 224,05\"), o cliente desmarca o que já tem em casa e põe tudo no carrinho com um toque. Vinho para harmonizar e item opcional chegam desmarcados. A lista de receitas mostra todas (antes parava em 12).' },
      { type: 'feat', description: 'Entrar e criar conta: telas no padrão da loja, erro em português, \"esqueci a senha\" pelo e-mail, CPF ou celular, e quem cria a conta vindo do checkout volta para o checkout.' },
      { type: 'fix', description: 'Produto oculto no painel ainda aparecia com botão de comprar e o checkout recusava. Agora some como indisponível no site inteiro.' },
      { type: 'fix', description: 'Conta suspensa que tentava entrar caía numa página de \"acesso negado\" sem explicação. Agora o motivo aparece na tela de entrar.' },
    ],
  },
  {
    version: '1.15.0',
    date: '04/10/2026',
    title: 'Fila de Envios, Oferta pelo Dia da Entrega e Adega com Ficha do Vinho',
    highlights: [
      { type: 'feat', description: 'Nova Fila de envios (Notificações): tudo que sai com hora marcada — encarte começando, últimas horas, oferta do dia, lembrete de carrinho, aviso manual — aparece antes de sair, para editar, aprovar, cancelar ou mandar na hora.' },
      { type: 'feat', description: 'Oferta vale no dia da entrega: depois do fechamento da loja, a oferta que acaba hoje sai do site e a que começa amanhã já aparece, porque o pedido será entregue (e cobrado no caixa) no próximo dia de abertura.' },
      { type: 'feat', description: 'Nome do encarte para o cliente por regra (\"VALIDADE NR\" vira \"Ofertas Relâmpago\") e aviso discreto de validade próxima no produto, no carrinho e na página do encarte.' },
      { type: 'feat', description: 'Lembrete de carrinho esquecido refeito: usa o carrinho de verdade do cliente logado, sai uma vez só, não vai para quem já comprou e o texto é personalizável. {nome} em qualquer aviso vira o primeiro nome do cliente.' },
      { type: 'feat', description: 'Dias de venda por produto (ex.: pizza com assadeira só de quinta a domingo): fora do dia o site mostra \"Só qui a dom\" e não deixa comprar.' },
      { type: 'feat', description: 'Pedido mostra o valor que o cliente aprovou e o valor final depois da separação, em R$ e %, no painel e no app de separação.' },
      { type: 'feat', description: 'O app de separação pode marcar como entregue e concluir o pedido depois do caixa, enquanto o entregador não tem celular da loja.' },
      { type: 'feat', description: 'Adega com ficha de cada vinho (tipo, uva, país, harmonização), filtros por tipo, país, uva e preço, e o bloco \"Sobre este vinho\" na página do produto.' },
      { type: 'fix', description: 'Produto sem preço no sistema da loja ficava à venda por R$ 0,00. Agora sai do site.' },
      { type: 'fix', description: 'Conferência do cupom do caixa lida cedo demais registrava \"nenhum item saiu no cupom\" de vez. Agora espera os itens e confere de novo.' },
    ],
  },
  {
    version: '1.14.0',
    date: '01/10/2026',
    title: 'Frete pela Tabela que o Cliente Paga, Banners, Layout do Site e Integrações',
    highlights: [
      { type: 'feat', description: 'Taxas de Entrega mostra e edita a tabela que o cliente realmente paga, por localidade. As taxas digitadas antes não valiam (a planilha antiga tinha prioridade); ficaram como sugestão para aplicar ou descartar. Frete grátis acima de um valor por localidade e simulador de frete.' },
      { type: 'feat', description: 'Banners refeitos: na ordem da loja, com a situação real (no ar, agendado, esperando encarte, não aparece), o destino do clique conferido e exibições, cliques e taxa de clique.' },
      { type: 'feat', description: 'Layout do Site mostra a página inicial bloco a bloco: o que cada bloco exibe, ocultar faixas e vitrines, destacar encarte e quanto cada vitrine leva ao carrinho e ao pedido.' },
      { type: 'feat', description: 'Vitrine Patrocinada ganhou relatório para o fornecedor: vezes vista, itens postos no carrinho, pedidos e vendas contra o período anterior, com resumo pronto para copiar.' },
      { type: 'feat', description: 'Pagamentos mostra o que o cliente aprovou no site contra o que o caixa cobrou (forma de pagamento, cupom e diferença por peso).' },
      { type: 'feat', description: 'Integrações refeita com o que importa do sistema da loja: no ar ou não, último sync do catálogo, pedidos sem DAV com \"Reenviar\", cancelamentos que não chegaram ao caixa e faturados que precisam de estorno.' },
      { type: 'feat', description: 'Antifraude refeito: reconhece a mesma pessoa em contas diferentes, dá nota de risco ao pedido (\"ligar antes de separar\") e bloqueia por CPF, WhatsApp, e-mail e aparelho.' },
      { type: 'feat', description: 'Identidade Visual: logo com prévia, WhatsApp da loja editável e o horário do rodapé vindo da configuração.' },
      { type: 'fix', description: 'Os encartes de 23 a 29/09 nunca chegaram ao site: o sync de encartes não estava ligado em produção. Ligado e conferido.' },
      { type: 'fix', description: 'Foto trocada no painel continuava antiga para quem já tinha visto. Agora atualiza em até 5 minutos.' },
      { type: 'fix', description: 'Encarte, cupom, banner e vitrine patrocinada acabavam às 21h da véspera (fuso errado). Agora valem o dia inteiro, no horário de Brasília.' },
    ],
  },
  {
    version: '1.13.0',
    date: '29/09/2026',
    title: 'Painel Refeito Tela a Tela',
    highlights: [
      { type: 'feat', description: 'Visão geral refeita: a operação agora, o resultado contra o período anterior, o caminho do cliente até o pedido (sem contar robôs), buscas sem resultado e a saúde do sistema.' },
      { type: 'feat', description: 'Pedidos, Separação e Entregas viram acompanhamento: abas, DAV e agendamento na lista, ações do momento no detalhe, WhatsApp com mensagem pronta, quem está esperando separador ou cliente, e entregas não feitas para tentar de novo.' },
      { type: 'feat', description: 'Produtos refeito: situação no site com o motivo, sync manual que funciona e ajustes do site (ocultar, sempre à venda, categoria, nome) que o sync respeita.' },
      { type: 'feat', description: 'Categorias vira Departamentos: números de cada departamento (no site, sem foto, em promoção, vendas em 30 dias), mostrar ou ocultar, ordem e nome no site.' },
      { type: 'feat', description: 'Clientes refeito: quem voltou, quem sumiu e quem nunca comprou, e a ficha com pedidos, mais comprados, endereços, senha, bloqueio, avisos e Clube Antenor.' },
      { type: 'feat', description: 'Notificações, Inteligência e Mostruário refeitos: avisos de oferta por algoritmo próprio (sem assinatura de IA), resultado de cada envio e o que os clientes olham e não levam.' },
      { type: 'feat', description: 'Editor completo de receitas (ingredientes, preparo, produtos sugeridos, relacionadas, rascunho, agendar e publicar), faixa de receitas na página inicial e \"receitas com este produto\" na página do produto.' },
      { type: 'feat', description: 'Equipe refeita (o que cada pessoa faz e o último uso) e Cupons com a situação real, os usos e o desconto concedido. Primeira compra passa a ser conferida e pedido cancelado devolve o cupom.' },
      { type: 'fix', description: 'Pedido duplicado: o carrinho é limpo antes de abrir o WhatsApp e o servidor recusa o mesmo pedido do mesmo cliente em 15 minutos.' },
      { type: 'fix', description: 'Item de balança com menos de 1 kg era gravado como 0 e sumia do site (ex.: maçã 0,18 kg).' },
    ],
  },
  {
    version: '1.12.0',
    date: '28/09/2026',
    title: 'Loja Mais Certeira: Vitrines, Compre Junto, Horário de Entrega e Busca pela Câmera',
    highlights: [
      { type: 'feat', description: 'Compre junto com os pares reais da cesta do caixa da loja (o que as pessoas levam juntas de verdade), antes das sugestões por tema.' },
      { type: 'feat', description: 'Busca pela câmera: o cliente lê o código de barras do produto e cai direto nele.' },
      { type: 'feat', description: 'Endereço do produto limpo e legível (/p/nome-do-produto-código), mapa do site para o Google e prévia certa no WhatsApp, com foto e nome.' },
      { type: 'feat', description: 'Horário de entrega claro no celular e no computador, feriados no painel, checkout agenda o pedido quando a loja está fechada e o servidor recusa pedido fora do horário.' },
      { type: 'feat', description: 'Menu do computador com Mercado, Promoções, Adega e Receitas.' },
      { type: 'feat', description: 'Check-up diário do sistema com resumo no Telegram.' },
      { type: 'feat', description: 'Departamento do produto passa a vir da classificação nova do sistema da loja, e a busca no painel e na separação acha produto sem digitar acento.' },
      { type: 'fix', description: 'Item pesável era cobrado pelo passo duas vezes, e cupom com código virava promoção automática.' },
      { type: 'fix', description: 'Mensagem do pedido no WhatsApp com valor no formato brasileiro (R$ 135,25) e contando produtos, sem somar kg com unidade.' },
      { type: 'fix', description: 'Contador do sininho não zerava ao ler a notificação.' },
    ],
  },
  {
    version: '1.11.0',
    date: '22/09/2026',
    title: 'Vitrine Patrocinada, Mostruário Inteligente e Catálogo Mais Limpo',
    highlights: [
      { type: 'feat', description: 'Nova tela "Vitrines Patrocinadas": monte uma vitrine dedicada a um fornecedor/parceria, com produtos escolhidos à mão, data de início/fim de vigência e liga/desliga rápido.' },
      { type: 'feat', description: 'Nova tela "Mostruário Inteligente": mostra quais produtos continuam à venda mesmo com estoque zerado no sistema (porque estão vendendo de verdade no caixa), quais estão em quarentena por corte de separação, e permite liberar manualmente.' },
      { type: 'fix', description: 'Produto que a loja parou de vender há tempos (descontinuado, fora do mix) agora some de verdade da loja depois de confirmado por um tempo — antes ficava aparecendo pra sempre mesmo sem estar mais disponível.' },
      { type: 'fix', description: 'Clicar em "Ver mais" numa vitrine da Home agora leva pros produtos daquela vitrine específica, não pra lista geral da loja.' },
      { type: 'fix', description: 'Vitrines da Home e Vitrine Patrocinada agora atualizam sozinhas quando o catálogo muda, sem o cliente precisar recarregar a página manualmente.' },
      { type: 'fix', description: 'Produtos de tabacaria continuam à venda pra quem busca ou entra direto na categoria, mas pararam de aparecer oferecidos automaticamente em vitrines e recomendações da Home.' },
    ],
  },
  {
    version: '1.10.0',
    date: '18/09/2026',
    title: 'Cupom de Boas-Vindas de Verdade, Nota Fiscal pro Cliente e Correções na Jornada de Compra',
    highlights: [
      { type: 'feat', description: 'Cupom de boas-vindas "BEMVINDO10" (10% de desconto, até R$30, pedido mínimo R$50, um uso por cliente) já está ativo e é aplicado automaticamente quando o cliente clica no banner da home.' },
      { type: 'feat', description: 'Cliente agora consegue baixar a nota fiscal do pedido direto na tela "Meus Pedidos", assim que ela é emitida no caixa da loja.' },
      { type: 'fix', description: 'Corrigido caso em que o preço promocional de um produto continuava valendo mesmo depois de a entrega já estar agendada pra depois do fim da promoção — agora o preço muda pra tabela normal nesse caso, evitando divergência com o caixa da loja.' },
      { type: 'fix', description: 'Cliente que fazia login não via mais nenhum jeito de acessar "Minha conta" pela página inicial (só o sino de notificações aparecia) — corrigido no desktop e no celular.' },
      { type: 'fix', description: 'A opção "entregar o quanto antes" no checkout podia prometer uma janela de horário além do expediente da loja perto do fechamento — agora respeita o horário de funcionamento.' },
      { type: 'fix', description: 'Foto errada aparecendo em dois produtos do Hortifruti foi removida (ficam sem foto até a correta ser cadastrada).' },
    ],
  },
  {
    version: '1.9.0',
    date: '13/09/2026',
    title: 'Cupons de Desconto, Encartes Ligados aos Banners e Notificações Mais Espertas',
    highlights: [
      { type: 'feat', description: 'Nova tela de Cupons: crie cupons de desconto em porcentagem, valor fixo ou frete grátis, com limite de usos (total e por cliente), início programado e opção de avisar todos os clientes por notificação quando criar. No carrinho, o cliente vê em tempo real quantas vagas restam de um cupom limitado.' },
      { type: 'feat', description: 'Banner agora pode ser vinculado a um encarte de verdade: informe o código do encarte e o clique já leva o cliente direto pros produtos daquela promoção, com preço "de/por" — sem precisar cadastrar nada duplicado.' },
      { type: 'feat', description: 'Notificações automáticas de início e fim de encarte: os clientes recebem um aviso quando um encarte começa e outro nas últimas horas antes de terminar.' },
      { type: 'feat', description: 'Notificação de carrinho abandonado: cliente que deixa item no carrinho e some recebe um lembrete depois de um tempo, só uma vez por carrinho.' },
      { type: 'feat', description: 'Broadcast de notificação ganhou segmentação (por inatividade ou categoria comprada) e agendamento pra data/hora futura, além de um histórico organizado por abas (campanhas, pedidos, tudo).' },
      { type: 'fix', description: 'Cliente às vezes recebia duas notificações da mesma mudança de status de pedido — agora é sempre uma.' },
      { type: 'fix', description: 'Cupom esgotado ou fora do prazo agora mostra uma mensagem clara explicando o motivo (ex: "Esse cupom já esgotou" ou "Só vale a partir de R$ 50,00"), em vez de simplesmente não funcionar.' },
      { type: 'fix', description: 'Upload de foto de banner às vezes travava com "sem conexão com o servidor" mesmo com a internet normal — era um problema de configuração interna, já corrigido.' },
      { type: 'fix', description: 'Janela de criar/editar banner ficava colada na borda direita da tela, desperdiçando o resto do espaço em monitores largos — agora abre centralizada e mais larga, com os campos reorganizados em blocos mais fáceis de seguir.' },
      { type: 'fix', description: 'Aviso de "produto adicionado ao carrinho" demorava pra sumir e aparecia colado na parte de baixo da tela, atrapalhando no celular — agora é mais rápido e aparece no topo.' },
    ],
  },
  {
    version: '1.8.0',
    date: '10/09/2026',
    title: 'Loja Migrou pro Sistema Próprio e Separação Ganhou Correções Importantes',
    highlights: [
      { type: 'feat', description: 'A loja passou a usar o sistema próprio (Solidcon) como fonte principal de catálogo, pedidos e faturamento, no lugar do sistema antigo. A troca foi testada de ponta a ponta antes de entrar no ar: pedido real, cancelamento e sincronização completa do catálogo.' },
      { type: 'feat', description: 'Pedido cancelado direto no caixa da loja agora reflete automaticamente aqui, sem precisar de ninguém avisar manualmente.' },
      { type: 'fix', description: 'Na tela "Atribuir separador" (Separação), era preciso digitar um código interno do banco de dados pra escolher quem ia separar o pedido — praticamente impossível de usar. Agora é uma lista com o nome de cada pessoa da equipe.' },
      { type: 'fix', description: 'No aplicativo de separação, o ajuste fino de peso (setas +/-) mudava de 0,01 em 0,01 — pra corrigir uma diferença pequena eram dezenas de toques. Agora o passo é maior, e digitar o peso direto continua funcionando.' },
      { type: 'fix', description: 'No aplicativo do entregador, marcar "Entregue" (o caso mais comum) também exigia digitar uma observação antes de liberar o botão de confirmar — só devia pedir isso quando a entrega falhasse.' },
      { type: 'fix', description: 'Botões "Iniciar Rota" e "Concluir Rota" do aplicativo do entregador não apareciam nunca, por uma comparação de status desatualizada.' },
      { type: 'fix', description: 'Ficha de produto pesável ou de produção própria às vezes mostrava "Estoque informado: -11" pro cliente, um número negativo do sistema interno que não faz sentido pra quem está comprando.' },
      { type: 'fix', description: 'Nome do sistema de origem do catálogo aparecia errado ("Solidcom") em vários lugares do painel — corrigido pra "Solidcon", com aviso claro de que está desligado desde a migração pro sistema próprio.' },
      { type: 'fix', description: 'Tela de Integrações dava erro ao clicar em "Mostrar Módulos" desde que o sistema próprio (Solidcon) foi adicionado à lista.' },
      { type: 'feat', description: 'Cancelamento automático: quando o pedido é cancelado no site, o sistema próprio agora cancela sozinho na retaguarda também, sem precisar de ninguém fazer isso na mão.' },
      { type: 'feat', description: 'Cliente cadastrado no clube de fidelidade da loja física e nota fiscal do pedido agora ficam disponíveis para consulta pelo sistema próprio.' },
      { type: 'fix', description: 'No aplicativo de separação, nome de produto comprido aparecia cortado com "...". Agora quebra em quantas linhas precisar, sem esconder nada.' },
      { type: 'fix', description: 'No aplicativo de separação, abrir um pedido já cancelado ou concluído mostrava "Nenhum item para separar" — confundia com bug. Agora avisa claramente que o pedido não está mais disponível.' },
      { type: 'fix', description: 'No checkout, quando o CEP cobre mais de um ponto de entrega (comum perto de divisa de bairro), a lista de opções agora aparece centralizada e em cards mais fáceis de ler, com um botão de destaque pra digitar o CEP na mão quando nenhuma opção bate com o endereço do cliente.' },
      { type: 'fix', description: 'No checkout, clicar em "Tentar GPS novamente" podia deixar a localidade escolhida antes travada, mesmo com o endereço já diferente.' },
    ],
  },
  {
    version: '1.7.0',
    date: '08/09/2026',
    title: 'Cliente Pode Cancelar de Verdade e Separação Ganha Leitor de Código',
    highlights: [
      { type: 'feat', description: 'Pedido cancelado pelo cliente agora é cancelado de verdade no sistema da loja. Antes o cancelamento só acontecia aqui — se o pedido já tivesse chegado no ERP, ele continuava aberto lá, sem ninguém saber.' },
      { type: 'feat', description: 'Quando o pedido é cancelado direto no caixa (não pelo cliente), isso agora chega até aqui e atualiza o status. Antes o pedido ficava "preso" no sistema como se ainda estivesse ativo.' },
      { type: 'feat', description: 'Peso e itens ajustados durante a separação passam a chegar no sistema da loja antes de o pedido ir para o caixa. O operador não precisa mais reconferir tudo na mão ao importar o pedido.' },
      { type: 'feat', description: 'Ao incluir um item durante a separação, agora dá para ler o código de barras pela câmera do celular, em vez de só buscar por nome ou digitar o código.' },
      { type: 'fix', description: 'No aplicativo de separação, ao ajustar o peso de um item pesável, o campo voltava sozinho para 0,01 sempre que a pessoa tentava apagar tudo para digitar o peso certo. Corrigido: agora dá para apagar e digitar normalmente.' },
      { type: 'feat', description: 'O entregador agora vê o código do pedido (o mesmo do PDV) na lista de entregas disponíveis e em cada parada da rota. Antes não tinha nenhum número pra se referir ao pedido numa ligação.' },
      { type: 'feat', description: 'O entregador ganhou aviso automático por WhatsApp pro cliente: ao marcar "Cheguei", "Entregue" ou "Não Entregue", já abre uma mensagem pronta explicando a situação — só falta confirmar o envio.' },
      { type: 'feat', description: 'Todos os aplicativos (Mercado, Admin, Separação e Entrega) ganharam ícone e identidade visual próprios ao instalar na tela inicial do celular. O painel Admin nem tinha essa opção antes.' },
      { type: 'fix', description: 'A foto de fundo da página da Adega às vezes parava de aparecer. O arquivo estava salvo com o formato errado; corrigido e com um reforço automático para quando a rede do cliente estiver instável.' },
    ],
  },
  {
    version: '1.6.0',
    date: '07/09/2026',
    title: 'Pedido Liberado Sozinho pelo Caixa e Avisos com o Número do PDV',
    highlights: [
      { type: 'feat', description: 'O pedido passa a ser liberado para o entregador sozinho, assim que a venda é finalizada no PDV. Antes essa etapa dependia de alguém avisar o sistema manualmente, e o pedido ficava parado depois de sair da separação. Precisa de uma configuração única no computador da loja.' },
      { type: 'feat', description: 'O aviso de pedido parado no computador da separação agora mostra o número do pedido (o mesmo que se digita no PDV). Antes avisava que havia pedido esperando, mas não qual — era preciso abrir o aplicativo e procurar.' },
      { type: 'fix', description: 'Na tela "Minha conta" do cliente, o andamento do pedido aparecia em inglês em várias etapas: quem tivesse pedido a caminho lia "OUT_FOR_DELIVERY". Agora todas as etapas aparecem em português e escritas para o cliente entender.' },
      { type: 'fix', description: 'Pedido novo passa a entrar no painel como "Confirmado" em vez de "Pendente". Pendente dava a entender que faltava alguma ação sua, quando o pedido já estava pronto para separação.' },
      { type: 'fix', description: 'Faltavam dois rótulos de situação no aplicativo de separação, que apareciam como código interno em vez de texto.' },
    ],
  },
  {
    version: '1.5.0',
    date: '03/09/2026',
    title: 'Checkout Destravado, Login que Dura e Avisos no Celular da Equipe',
    highlights: [
      { type: 'fix', description: 'O cliente era impedido de fechar o pedido quando pedia mais unidades do que o estoque do Solidcon mostrava — e a mensagem nem dizia qual produto era. Agora o estoque decide apenas se o produto aparece na loja: quem vê pode pedir a quantidade que quiser, e a falta é resolvida na separação.' },
      { type: 'fix', description: 'Voltar ao carrinho durante o checkout apagava tudo que o cliente já tinha digitado: nome, WhatsApp, CPF, endereço e o CEP. Ele tinha que preencher de novo, e muita gente desiste aí. Agora nada se perde.' },
      { type: 'fix', description: 'Nos CEPs que atendem mais de um ponto (condomínios), a escolha da localidade ficava escondida embaixo da tela no celular — o cliente não via e achava que o botão de avançar estava quebrado. Agora abre uma janela na frente dele.' },
      { type: 'feat', description: 'Depois do pedido confirmado, o cliente é convidado a criar uma senha e finalizar o cadastro. Antes ele era reconhecido pelo sistema, mas nunca conseguia entrar para acompanhar os próprios pedidos.' },
      { type: 'feat', description: 'Cliente e equipe param de ser deslogados todo dia: a sessão passa a durar 30 dias. Os aplicativos de separação e entrega ficam prontos no celular do funcionário, sem pedir login a cada turno.' },
      { type: 'feat', description: 'Separação e entrega passam a avisar no celular: o separador é chamado quando entra pedido para separar, e o entregador quando um pedido é liberado pelo caixa. Antes só descobria quem lembrasse de abrir o aplicativo e olhar a lista.' },
      { type: 'fix', description: 'Desativar um funcionário na tela Equipe agora corta o acesso dele na hora. Antes ele continuava usando o sistema até o acesso vencer sozinho — o mesmo valia para tirar o acesso a um módulo.' },
      { type: 'fix', description: 'Os aplicativos de separação e entrega não tinham ícone: instalar na tela inicial do celular gerava um atalho sem imagem. Corrigido.' },
    ],
  },
  {
    version: '1.4.0',
    date: '02/09/2026',
    title: 'Entregas no Ar, Loja Destravada e Avisos ao Separador',
    highlights: [
      { type: 'fix', description: 'A loja pararia de vender assim que as janelas de entrega vencessem — bastava esquecer de cadastrar as de amanhã e todo cliente veria "janela de entrega inválida" no fechamento do pedido. Corrigido antes de acontecer.' },
      { type: 'fix', description: 'O aplicativo do entregador estava completamente quebrado: dava erro logo depois do login, sempre. Faltava uma coluna no banco que o sistema esperava desde o início.' },
      { type: 'feat', description: 'Nova tela "Entregas" em Operações: mostra os pedidos prontos esperando, monta a rota e libera para o entregador. Antes o pedido parava no caixa e ninguém conseguia passá-lo adiante.' },
      { type: 'feat', description: 'O entregador agora pega a entrega pelo próprio celular: vê a fila de pedidos prontos e toca em "pegar". A rota se monta sozinha, sem precisar de computador. Se dois entregadores tocarem no mesmo pedido, só um leva.' },
      { type: 'feat', description: 'O pedido só aparece para o entregador depois de finalizado no PDV — entregar mercadoria antes de faturar não é mais possível.' },
      { type: 'fix', description: 'A rota ficava marcada como "Montando" para sempre, mesmo com o entregador já na rua. Agora acompanha as paradas e fecha sozinha quando a última é entregue.' },
      { type: 'feat', description: 'O separador passa a ver quais itens o cliente NÃO aceita trocar. Antes ele decidia no escuro se podia substituir um produto em falta — e é ele quem fala com o cliente.' },
      { type: 'fix', description: 'Na confirmação de envio ao caixa, os botões apareciam espremidos num canto. Corrigidos, e com "Confirmar Envio" à esquerda e "Cancelar" à direita de propósito: toque duplo sem querer agora cai no Cancelar, não no envio, que é irreversível.' },
      { type: 'feat', description: 'A tela de Notificações ganhou histórico: o que foi disparado, quando, para quantos clientes e quantos leram.' },
      { type: 'feat', description: 'Ao disparar uma notificação dá para anexar um produto (com foto e link) ou apontar para um banner — o aviso abre exatamente onde aquele banner abre.' },
    ],
  },
  {
    version: '1.3.0',
    date: '28/08/2026',
    title: 'Avisos aos Clientes, E-mail Voltando a Sair e Vitrine Vigiada',
    highlights: [
      { type: 'fix', description: 'E-mail de "esqueci minha senha" nunca saía — nem o seu, nem o do cliente. A configuração de envio nunca chegou ao servidor. Corrigido e testado: agora sai de nao-responda@antenorefilhos.com.br.' },
      { type: 'feat', description: 'A lista de clientes ganhou a coluna "Avisos": mostra quem aceitou receber notificação no navegador. Antes não dava pra saber quantas pessoas um disparo alcançaria.' },
      { type: 'fix', description: 'O botão "Ativar notificações" da loja sumia quando o cliente passava o mouse em cima. Ele continuava funcionando, mas ninguém clica no que não vê — é provável que seja por isso que ninguém tinha ativado.' },
      { type: 'fix', description: 'As notificações chegavam com o logo apagado, se empilhavam uma sobre a outra e abriam uma aba nova a cada clique, fazendo o carrinho do cliente parecer perdido. As três coisas foram ajustadas.' },
      { type: 'fix', description: 'Quem fechava o aviso de notificação sem responder recebia "permissão bloqueada" e a instrução de mexer nas configurações do navegador — quando bastava tocar de novo. No celular Android isso era o caso comum, porque o Chrome mostra a pergunta como um sininho discreto que passa despercebido.' },
      { type: 'fix', description: 'A instrução para desbloquear notificação mandava procurar um "cadeado" que não existe no celular. Agora o texto muda conforme o aparelho.' },
      { type: 'fix', description: 'A geração automática de textos por IA tinha parado de funcionar: o modelo usado foi descontinuado pelo fornecedor em 26/08. Trocado por um atual, e agora uma falha dessas aparece como erro em vez de passar por "a IA decidiu não avisar".' },
      { type: 'feat', description: 'A loja passou a ser vigiada: se um produto marcado como SEMPRE no Solidcon sumir da vitrine, você recebe um e-mail de madrugada com a lista. Foi o que aconteceu com o "Limão kg".' },
      { type: 'fix', description: 'Produto marcado como SEMPRE no Solidcon sumia da vitrine e da busca sozinho, voltando só no dia seguinte. Eram 22 itens escondidos por engano (banana, tomate, melancia, laranja, couve, músculo, patinho, alcatra moída). Corrigido na raiz.' },
      { type: 'perf', description: 'Preço e estoque do Solidcon passam a ser atualizados 4 vezes por dia, em vez de só uma. A sincronização de encartes e promoções, que estava desligada, foi ligada.' },
      { type: 'feat', description: 'Banners agora aceitam uma foto separada para celular, e a foto se ajusta ao lado onde o texto está, para não cobrir o produto.' },
      { type: 'feat', description: 'Os banners passaram a contar quantas vezes foram vistos, não só quantas vezes foram clicados.' },
      { type: 'feat', description: 'A tela de banners ganhou explicações em cada campo, e o campo "Página de publicação" passou a funcionar de verdade — antes era salvo e ignorado.' },
      { type: 'fix', description: 'Alteração de banner no painel aparecia na loja só depois de limpar o cache do navegador. Agora aparece na hora.' },
    ],
  },
  {
    version: '1.2.8',
    date: '27/08/2026',
    title: 'Banner de Categoria na Loja e Ajustes de Navegação',
    highlights: [
      { type: 'feat', description: 'Banner de categoria agora aparece na loja: no topo da página da categoria escolhida e na Adega. Antes dava pra cadastrar, mas ele não era exibido em lugar nenhum.' },
      { type: 'feat', description: 'Dois modelos prontos de banner de categoria (Açougue e Adega) para começar sem partir do zero.' },
      { type: 'feat', description: 'Cliques nos banners intercalados passam a ser contabilizados, como já acontecia nos demais.' },
      { type: 'fix', description: 'Loja não desliza mais alguns pixels para o lado — a página deixou de ter barra de rolagem horizontal.' },
      { type: 'fix', description: 'Banners perderam o contorno dourado em volta: a foto agora vai até a borda do card, sem moldura.' },
      { type: 'fix', description: 'Botão dos banners de exemplo levava de volta para a mesma página. Agora aponta para as promoções.' },
    ],
  },
  {
    version: '1.2.7',
    date: '27/08/2026',
    title: 'Carrossel Hero em Cards, Overlay Direcional e Controle de Tempo',
    highlights: [
      { type: 'feat', description: 'Carrossel Hero virou faixa de cards individuais: cada banner desliza inteiro (imagem e texto juntos), com swipe 1:1 acompanhando o dedo.' },
      { type: 'feat', description: 'Tempo de exibição configurável por slide (3s, 5s, 7s, 10s ou valor livre até 60s) — banner com texto longo pode ficar mais tempo na tela.' },
      { type: 'feat', description: 'Overlay agora acompanha o alinhamento: escurece o lado onde o texto está e libera o outro pra foto aparecer.' },
      { type: 'feat', description: 'Cor do overlay aplicada com fidelidade — verde, azul, dourado e cores fortes não saem mais lavadas.' },
      { type: 'feat', description: 'Novo modelo pronto de banner para páginas de categoria (Destaque do Departamento).' },
      { type: 'feat', description: 'Limite de caracteres com contador nos campos do banner, alinhado ao que cabe sem cortar na loja.' },
      { type: 'fix', description: 'Hero e banners intercalados unificados em 3 zonas (selo no topo, texto no meio, botão na base) e com a mesma altura.' },
      { type: 'fix', description: 'Bolinhas do carrossel saíram de cima da foto para abaixo do card, centralizadas.' },
      { type: 'fix', description: 'Swipe do Hero voltou a funcionar no iPhone (Safari e Chrome).' },
      { type: 'fix', description: 'Edição de banner no admin reflete na loja em segundos, sem esperar o cache antigo de 10 minutos.' },
    ],
  },
  {
    version: '1.2.6',
    date: '26/08/2026',
    title: 'Gestão Visual de Banners, Sync Assíncrono e Expurgo ERP',
    highlights: [
      { type: 'feat', description: 'Novo modal de Banners em 2 camadas: básica com cards visuais ilustrados e avançada em acordeão.' },
      { type: 'feat', description: 'Sincronização assíncrona do ERP Solidcon em segundo plano com acompanhamento de status em tempo real.' },
      { type: 'feat', description: 'Distribuição intercalada e equilibrada dos banners promocionais entre as prateleiras da loja.' },
      { type: 'fix', description: 'Expurgo e inativação automática de produtos desativados no Solidcon (respeito a ativo=false no catálogo).' },
      { type: 'fix', description: 'Eliminação definitiva do vácuo no rodapé com alinhamento milimétrico acima da navegação mobile.' },
    ],
  },
  {
    version: '1.2.5',
    date: '24/08/2026',
    title: 'Módulo de Mídia, Encartes ERP e Experiência Adega',
    highlights: [
      { type: 'feat', description: 'Unificação total dos gerenciadores em StoreBanners (Hero, Intercalado, Categorias e Tarjas).' },
      { type: 'feat', description: 'Vínculo de campanhas e encartes com o ERP Solidcon com vigência automática.' },
      { type: 'feat', description: 'Filtros por tipo de vinho na Adega (Tintos, Brancos, Rosés, Suaves, Espumantes).' },
      { type: 'fix', description: 'Busca inteligente de produtos no Admin com tokenização e ordenação por relevância.' },
      { type: 'fix', description: 'Ajuste do espaçamento inferior do rodapé no mobile e desktop.' },
    ],
  },
  {
    version: '1.2.4',
    date: '22/08/2026',
    title: 'Deduplicação Multi-EAN & Correções de Catálogo',
    highlights: [
      { type: 'fix', description: 'Fusão de 971 grupos de produtos duplicados no banco (catálogo consolidado sem duplicatas).' },
      { type: 'fix', description: 'Busca e leitor de código de barras aceitam EAN principal e secundários.' },
      { type: 'fix', description: 'Purga de categorias legadas do ERP mantendo estritamente as 17 categorias comerciais oficiais.' },
      { type: 'fix', description: 'Página da Adega carregando 54 rótulos ativos com fotos nítidas sobre fundo champagne.' },
    ],
  },
  {
    version: '1.2.3',
    date: '21/08/2026',
    title: 'Master Sprint: Storefront, Adega & Páginas Legais',
    highlights: [
      { type: 'feat', description: 'Páginas oficiais de Termos de Uso e Política de Privacidade (LGPD).' },
      { type: 'feat', description: 'Rodapé institucional completo com horários de loja e delivery, dados fiscais e métodos de pagamento.' },
      { type: 'feat', description: 'Novo visual da Adega com header glassmorphism e cards dark premium.' },
    ],
  },
];

const TYPE_CONFIG: Record<ChangelogRelease['highlights'][number]['type'], { label: string; icon: typeof Sparkles; className: string }> = {
  feat: { label: 'Novidade', icon: Sparkles, className: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  fix: { label: 'Correção', icon: Wrench, className: 'border-amber-200 bg-amber-50 text-amber-700' },
  perf: { label: 'Performance', icon: Gauge, className: 'border-blue-200 bg-blue-50 text-blue-700' },
  docs: { label: 'Documentação', icon: FileText, className: 'border-gray-200 bg-gray-50 text-gray-700' },
};

interface ChangelogModalProps {
  open: boolean;
  onClose: () => void;
}

export function ChangelogModal({ open, onClose }: ChangelogModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-2xl flex flex-col animate-in fade-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100 bg-[linear-gradient(180deg,#fffafc_0%,#fff_100%)] dark:bg-none dark:bg-white">
          <div>
            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
              <Sparkles size={18} className="text-[#8A6A3A]" />
              Novidades do Admin
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">Histórico de versões e atualizações recentes</p>
          </div>
          <Button
            onClick={onClose}
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-full text-gray-400 hover:bg-gray-100"
            aria-label="Fechar changelog"
          >
            <X size={18} />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-8">
          {ADMIN_CHANGELOG.map((release, idx) => (
            <div key={release.version} className="relative">
              {idx < ADMIN_CHANGELOG.length - 1 && (
                <div className="absolute left-[7px] top-6 bottom-[-2rem] w-px bg-gray-100" />
              )}
              <div className="flex items-start gap-3">
                <div className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-[#5D082A] bg-white" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-gray-900">v{release.version}</span>
                    <span className="text-xs text-gray-400">{release.date}</span>
                  </div>
                  <h3 className="mt-0.5 text-sm font-semibold text-[#5D082A]">{release.title}</h3>
                  <ul className="mt-3 space-y-2">
                    {release.highlights.map((highlight, hIdx) => {
                      const config = TYPE_CONFIG[highlight.type];
                      const Icon = config.icon;
                      return (
                        <li key={hIdx} className="flex items-start gap-2 text-sm text-gray-600">
                          <Badge variant="outline" className={`mt-0.5 shrink-0 h-auto px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${config.className}`}>
                            <Icon size={10} />
                            {config.label}
                          </Badge>
                          <span className="leading-relaxed">{highlight.description}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="px-6 py-3 border-t border-gray-100 text-center">
          <p className="text-[11px] text-gray-400">Antenor & Filhos · Painel Admin</p>
        </div>
      </div>
    </div>
  );
}
