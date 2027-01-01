import { prisma } from "@/lib/prisma";
import { formatMoeda } from "@/lib/format";
import { historicoDe, historicoDaTransacao, historicoDaAdministracao, type ItemHistorico, type Tipo } from "@/lib/transacoes/historico";
import { labelColuna as etapaDaGestao, COLUNAS_KANBAN as ETAPAS_DA_GESTAO, TIPO_GESTAO_LABEL } from "@/lib/gestoes/opcoes";
import { labelColuna as etapaDaManutencao } from "@/lib/manutencao/opcoes";
import { labelColuna as etapaDoMarketing } from "@/lib/marketing/opcoes";
import { ORIGEM_CARGA_ILIST, ORIGEM_EXTERNO } from "@/lib/imoveis/externo";

// Tudo o que aconteceu com o imóvel, numa linha do tempo só: as alterações registradas pelo sistema (logs_alteracao)
// no imóvel e no que está ligado a ele, mais as datas que os próprios registros guardam (assinaturas, propostas,
// atividades, pagamentos). Só leitura.
export type GrupoHistorico = "cadastro" | "negocios" | "financeiro" | "servicos";
// soData: a origem é um campo só de data (sem hora), não pode ser convertido para o fuso
export type ItemDoImovel = ItemHistorico & { grupo: GrupoHistorico; soData?: boolean };

const CAMPOS_IMOVEL: [string, string, Tipo][] = [
  ["endereco", "Endereço", "texto"],
  ["tipo_imovel", "Tipo de imóvel", "texto"],
  ["status_imovel", "Status do cadastro", "texto"],
  ["tipo_oferta", "Tipo de oferta", "texto"],
  ["proprietarios", "Proprietários", "texto"],
  ["parceiro_id", "Corretor captador", "pessoa"],
  ["loja_id", "Loja", "loja"],
  ["valor_venda", "Valor de venda", "moeda"],
  ["valor_avaliacao", "Valor de avaliação", "moeda"],
  ["validade_avaliacao", "Validade da avaliação", "data"],
  ["rua", "Rua", "texto"],
  ["n_predial", "Número", "texto"],
  ["complemento", "Complemento", "texto"],
  ["bairro", "Bairro", "texto"],
  ["cep", "CEP", "texto"],
  ["inscricao", "Inscrição municipal", "texto"],
  ["matricula", "Matrícula", "texto"],
  ["anuncio_id", "ID do anúncio", "texto"],
  ["anuncio_url", "Link do anúncio", "troca"],
  ["pasta_url", "Pasta", "troca"],
  ["descricao", "Descrição", "texto"],
  ["excluido", "Cadastro apagado", "simnao"]
];
const CAMPOS_GESTAO: [string, string, Tipo][] = [
  ["coluna", "Etapa", "texto"],
  ["valor_venda", "Valor", "moeda"],
  ["porc_honorario", "Honorário", "percentual"],
  ["data_assinatura", "Data de assinatura", "data"],
  ["prazo_gestao_meses", "Prazo (meses)", "texto"],
  ["parceiro_id", "Corretor", "pessoa"],
  ["chave_com", "Chave com", "texto"],
  ["excluido", "Apagada", "simnao"]
];
const CAMPOS_MANUTENCAO: [string, string, Tipo][] = [
  ["coluna", "Etapa", "texto"],
  ["titulo", "Título", "texto"],
  ["urgencia", "Urgência", "texto"],
  ["custo_estimado", "Custo estimado", "moeda"],
  ["custo_final", "Custo final", "moeda"],
  ["autorizado_por", "Autorizado por", "texto"],
  ["chave_com", "Chave com", "texto"]
];
const CAMPOS_MARKETING: [string, string, Tipo][] = [
  ["coluna", "Etapa", "texto"],
  ["titulo", "Título", "texto"],
  ["data_captacao", "Data da captação", "data"],
  ["data_publicacao", "Data da publicação", "data"]
];
const CAMPOS_ANDAMENTO: [string, string, Tipo][] = [
  ["status_andamento", "Situação", "texto"],
  ["processo", "Processo", "texto"],
  ["valor_venda", "Valor de venda", "moeda"],
  ["valor_financiado", "Valor financiado", "moeda"],
  ["data_conclusao", "Conclusão", "data"],
  ["observacao", "Observação", "texto"]
];

const idsDasEtapas = new RegExp(`\\b(${ETAPAS_DA_GESTAO.map((c) => c.id).join("|")})\\b`, "g");

export async function historicoDoImovel(imovelId: string, { financeiro }: { financeiro: boolean }): Promise<ItemDoImovel[]> {
  const imovel = await prisma.imoveis.findUnique({
    where: { id: imovelId },
    select: {
      data_cadastro: true,
      origem: true,
      adm_imoveis: { where: { excluido: false }, select: { id: true, data_entrada: true, data_assinatura: true, status: true, clientes: { select: { nome: true } } } },
      transacoes: {
        where: { excluido: false },
        select: {
          id: true,
          tipo: true,
          status: true,
          data_cadastro: true,
          data_assinatura: true,
          data_vencimento: true,
          valor_transacao: true,
          clientes_transacoes_cliente_contraparte_idToclientes: { select: { nome: true } }
        }
      },
      gestoes: {
        where: { excluido: false },
        select: {
          id: true,
          tipo: true,
          coluna: true,
          data_cadastro: true,
          data_assinatura: true,
          anuncio_confirmado_em: true,
          parceiros: { select: { nome: true } },
          atividades: { select: { id: true, titulo: true, data: true, feito: true, notas: true } },
          notas: { select: { id: true, texto: true, criado_em: true } }
        }
      },
      propostas: { select: { id: true, created_at: true, valor_proposta: true, parceiros: { select: { nome: true } }, clientes: { select: { nome: true } } } },
      andamentos: { where: { excluido: false }, select: { id: true, data_inicio: true, data_conclusao: true, tipo_contrato: true } },
      manutencoes: { where: { excluido: false }, select: { id: true, titulo: true, created_at: true } },
      marketing_ordens: { where: { excluido: false }, select: { id: true, titulo: true, created_at: true, data_publicacao: true } },
      solicitacoes_agenda: { where: { excluido: false }, select: { id: true, titulo: true, data_hora_confirmada: true, cancelado_em: true, cancelado_motivo: true } }
    }
  });
  if (!imovel) return [];

  const itens: ItemDoImovel[] = [];
  const agora = Date.now();
  // o que ainda vai acontecer não é histórico
  const marco = (id: string, quando: Date | null | undefined, grupo: GrupoHistorico, acao: string, detalhes: (string | null | undefined | false)[] = [], soData = false) => {
    if (!quando || quando.getTime() > agora) return;
    itens.push({ id, quando: quando.toISOString(), quem: null, acao, grupo, soData, detalhes: detalhes.filter((d): d is string => !!d) });
  };
  // anexa as alterações registradas e diz se o cadastro em si já está entre elas
  const alteracoes = (logs: ItemHistorico[], grupo: GrupoHistorico, prefixo = "", trocar: (d: string) => string = (d) => d) => {
    for (const l of logs) itens.push({ ...l, grupo, acao: prefixo ? `${prefixo} · ${l.acao}` : l.acao, detalhes: l.detalhes.map(trocar) });
    return logs.some((l) => l.acao.startsWith("Cadastrou"));
  };

  // as alterações em lançamentos do financeiro ficam no grupo de pagamentos, só para quem tem acesso
  const doDinheiro = (acao: string) => acao.includes("lançamento");
  const idsDasMovimentacoes = financeiro
    ? await prisma.movimentacoes.findMany({ where: { transacao_id: { in: imovel.transacoes.map((t) => t.id) } }, select: { id: true, transacao_id: true } })
    : [];

  const porId = <T extends { id: string }>(lista: T[], buscar: (x: T) => Promise<ItemHistorico[]>) => Promise.all(lista.map(async (x) => ({ x, logs: await buscar(x) })));

  const [doImovel, gestoes, adms, transacoes, manutencoes, marketing, andamentos, propostas, movimentacoes] = await Promise.all([
    historicoDe(imovelId, [], CAMPOS_IMOVEL),
    porId(imovel.gestoes, (g) => historicoDe(g.id, [], CAMPOS_GESTAO)),
    porId(imovel.adm_imoveis, (a) => historicoDaAdministracao(a.id, [])),
    porId(imovel.transacoes, (t) => historicoDaTransacao(t.id, idsDasMovimentacoes.filter((m) => m.transacao_id === t.id).map((m) => m.id))),
    porId(imovel.manutencoes, (m) => historicoDe(m.id, [], CAMPOS_MANUTENCAO)),
    porId(imovel.marketing_ordens, (m) => historicoDe(m.id, [], CAMPOS_MARKETING)),
    porId(imovel.andamentos, (a) => historicoDe(a.id, [], CAMPOS_ANDAMENTO)),
    porId(imovel.propostas, (p) => historicoDe(p.id, [], [])),
    financeiro
      ? prisma.movimentacoes.findMany({
          where: { transacao_id: { in: imovel.transacoes.map((t) => t.id) }, pago: true, data_pagamento: { not: null } },
          select: { id: true, tipo: true, valor: true, data_pagamento: true, descricao: true, categorias_financeiras: { select: { nome: true } } }
        })
      : Promise.resolve([])
  ]);

  if (!alteracoes(doImovel, "cadastro")) {
    const acao =
      imovel.origem === ORIGEM_CARGA_ILIST
        ? "Imóvel cadastrado a partir do anúncio no iList"
        : imovel.origem === ORIGEM_EXTERNO
          ? "Imóvel de fora cadastrado a partir de uma proposta"
          : "Imóvel cadastrado";
    marco(`imovel-${imovelId}`, imovel.data_cadastro, "cadastro", acao, [], true);
  }

  for (const { x: g, logs } of gestoes) {
    const nome = TIPO_GESTAO_LABEL[g.tipo] ?? "Gestão";
    const temCadastro = alteracoes(logs, "negocios", nome, (d) => d.replace(idsDasEtapas, (id) => etapaDaGestao(id)));
    if (!temCadastro) marco(`g-${g.id}`, g.data_cadastro, "negocios", `${nome} aberta`, [g.parceiros && `Corretor: ${g.parceiros.nome}`, `Etapa atual: ${etapaDaGestao(g.coluna)}`], true);
    marco(`g-ass-${g.id}`, g.data_assinatura, "negocios", `Contrato de ${nome.toLowerCase()} assinado`, [], true);
    marco(`g-anu-${g.id}`, g.anuncio_confirmado_em, "negocios", "Anúncio no site confirmado");
    for (const a of g.atividades) marco(`ga-${a.id}`, a.data, "servicos", `${a.feito ? "Atividade feita" : "Atividade marcada"}: ${a.titulo}`, [a.notas], true);
    for (const n of g.notas) marco(`gn-${n.id}`, n.criado_em, "negocios", `Anotação na ${nome.toLowerCase()}`, [n.texto]);
  }

  for (const { x: a, logs } of adms) {
    alteracoes(logs, "negocios", "Administração");
    marco(`a-${a.id}`, a.data_entrada, "negocios", "Entrou em administração", [a.clientes && `Proprietário: ${a.clientes.nome}`, `Situação atual: ${a.status}`], true);
    marco(`a-ass-${a.id}`, a.data_assinatura, "negocios", "Contrato de administração assinado", [], true);
  }

  for (const { x: t, logs } of transacoes) {
    const venda = t.tipo === "Compra e Venda";
    const nome = venda ? "Venda" : "Locação";
    const interessado = t.clientes_transacoes_cliente_contraparte_idToclientes?.nome;
    // o imóvel pode ter várias locações: cada linha diz de quem é
    const deQuem = interessado ? `${nome} (${interessado.split(" ").slice(0, 2).join(" ")})` : nome;
    const temCadastro = alteracoes(logs.filter((l) => !doDinheiro(l.acao)), "negocios", deQuem);
    if (financeiro) alteracoes(logs.filter((l) => doDinheiro(l.acao)), "financeiro", deQuem);
    const detalhes = [interessado && `${venda ? "Comprador" : "Locatário"}: ${interessado}`, t.valor_transacao !== null && `Valor: ${formatMoeda(t.valor_transacao)}`, t.status && `Situação atual: ${t.status}`];
    if (!temCadastro) marco(`t-${t.id}`, t.data_cadastro, "negocios", `${nome} cadastrada`, detalhes, true);
    marco(`t-ass-${t.id}`, t.data_assinatura, "negocios", venda ? "Venda assinada" : "Contrato de locação assinado", detalhes, true);
    if (!venda) marco(`t-fim-${t.id}`, t.data_vencimento, "negocios", "Fim do prazo do contrato de locação", [interessado && `Locatário: ${interessado}`], true);
  }

  for (const { x: p, logs } of propostas) {
    alteracoes(logs, "negocios");
    marco(`p-${p.id}`, p.created_at, "negocios", `Proposta de compra: ${formatMoeda(p.valor_proposta)}`, [`Corretor: ${p.parceiros.nome}`, `Interessado: ${p.clientes.nome}`]);
  }

  for (const { x: a, logs } of andamentos) {
    alteracoes(logs, "negocios", "Financiamento");
    marco(`f-ini-${a.id}`, a.data_inicio, "negocios", "Financiamento iniciado", [a.tipo_contrato], true);
    marco(`f-fim-${a.id}`, a.data_conclusao, "negocios", "Financiamento concluído", [], true);
  }

  for (const { x: m, logs } of manutencoes) {
    const temCadastro = alteracoes(logs, "servicos", `Manutenção "${m.titulo}"`, (d) => d.replace(/^Etapa: (.+) → (.+)$/, (_, de, para) => `Etapa: ${etapaDaManutencao(de)} → ${etapaDaManutencao(para)}`));
    if (!temCadastro) marco(`m-${m.id}`, m.created_at, "servicos", `Manutenção aberta: ${m.titulo}`);
  }

  for (const { x: m, logs } of marketing) {
    const temCadastro = alteracoes(logs, "servicos", `Marketing "${m.titulo}"`, (d) => d.replace(/^Etapa: (.+) → (.+)$/, (_, de, para) => `Etapa: ${etapaDoMarketing(de)} → ${etapaDoMarketing(para)}`));
    if (!temCadastro) marco(`mk-${m.id}`, m.created_at, "servicos", `Ordem de marketing aberta: ${m.titulo}`);
    marco(`mk-pub-${m.id}`, m.data_publicacao, "servicos", `Publicado: ${m.titulo}`, [], true);
  }

  for (const s of imovel.solicitacoes_agenda) {
    if (s.cancelado_em) marco(`s-can-${s.id}`, s.cancelado_em, "servicos", `Agenda cancelada: ${s.titulo}`, [s.cancelado_motivo]);
    else marco(`s-${s.id}`, s.data_hora_confirmada, "servicos", `Agenda: ${s.titulo}`);
  }

  for (const m of movimentacoes) {
    const oQue = m.descricao || m.categorias_financeiras?.nome || "lançamento";
    marco(`mv-${m.id}`, m.data_pagamento, "financeiro", `${m.tipo === "Recebimento" ? "Recebido" : "Pago"}: ${formatMoeda(m.valor)}`, [oQue], true);
  }

  return itens.sort((a, b) => b.quando.localeCompare(a.quando));
}
