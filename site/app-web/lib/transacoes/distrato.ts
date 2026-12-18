// Pedido de distrato de compra e venda: o corretor pede pelo portal (com as condições combinadas), a venda sobe para
// "Elaboração do Contrato" marcada como DISTRATO e o administrativo decide. Aceitar leva a venda para o Status Distrato
// (o Andamento vira Cancelado sozinho); recusar ou cancelar devolve o Status e o Andamento de antes.
import { prisma } from "@/lib/prisma";
import { STATUS_COMPRA_VENDA_CANCELAMENTO } from "@/lib/transacoes/opcoes";
import { STATUS_PEDIDO_DISTRATO, MINIMO_CARACTERES_CONDICOES } from "@/lib/transacoes/distrato-opcoes";

const DIAS_AVISO_RESPOSTA = 7;

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export type PedidoDistrato = {
  id: string;
  transacaoId: string;
  condicoes: string;
  status: string;
  solicitadoEm: Date;
  solicitadoPorId: string;
  solicitadoPor: string | null;
  decididoEm: Date | null;
  decididoPor: string | null;
  resposta: string | null;
};

async function nomesDe(ids: (string | null)[]): Promise<Map<string, string>> {
  const lista = [...new Set(ids.filter((x): x is string => !!x))];
  if (lista.length === 0) return new Map();
  const linhas = await prisma.parceiros.findMany({ where: { id: { in: lista } }, select: { id: true, nome: true } });
  return new Map(linhas.map((p) => [p.id, p.nome]));
}

async function paraPedidos(linhas: Awaited<ReturnType<typeof prisma.transacoes_distratos.findMany>>): Promise<PedidoDistrato[]> {
  const nomes = await nomesDe(linhas.flatMap((l) => [l.solicitado_por, l.decidido_por]));
  return linhas.map((l) => ({
    id: l.id,
    transacaoId: l.transacao_id,
    condicoes: l.condicoes,
    status: l.status,
    solicitadoEm: l.solicitado_em,
    solicitadoPorId: l.solicitado_por,
    solicitadoPor: nomes.get(l.solicitado_por) ?? null,
    decididoEm: l.decidido_em,
    decididoPor: l.decidido_por ? (nomes.get(l.decidido_por) ?? null) : null,
    resposta: l.resposta
  }));
}

// Pedidos de uma venda, do mais novo para o mais antigo.
export async function pedidosDaVenda(transacaoId: string): Promise<PedidoDistrato[]> {
  return paraPedidos(await prisma.transacoes_distratos.findMany({ where: { transacao_id: transacaoId }, orderBy: { solicitado_em: "desc" } }));
}

// Vendas com pedido aberto, para marcar as linhas das listas. Mapa: id da venda → quem pediu e quando.
export async function vendasComDistratoPendente(transacaoIds?: string[]): Promise<Set<string>> {
  const linhas = await prisma.transacoes_distratos.findMany({
    where: { status: "pendente", ...(transacaoIds ? { transacao_id: { in: transacaoIds } } : {}) },
    select: { transacao_id: true }
  });
  return new Set(linhas.map((l) => l.transacao_id));
}

// Último pedido de cada venda do corretor, para ele acompanhar a resposta.
export async function ultimosPedidosPorVenda(transacaoIds: string[]): Promise<Map<string, PedidoDistrato>> {
  if (transacaoIds.length === 0) return new Map();
  const linhas = await prisma.transacoes_distratos.findMany({ where: { transacao_id: { in: transacaoIds } }, orderBy: { solicitado_em: "desc" } });
  const pedidos = await paraPedidos(linhas);
  const mapa = new Map<string, PedidoDistrato>();
  for (const p of pedidos) if (!mapa.has(p.transacaoId)) mapa.set(p.transacaoId, p);
  return mapa;
}

// Financiamento ligado à venda: a avaliação do comprador (ou de quem participa dela) e/ou o processo (andamento) aberto para o
// mesmo imóvel. Avaliação apagada não conta; avaliação cujos andamentos são todos de outro imóvel também não.
export type FinanciamentoLigado = { avaliacaoId: string; avaliacaoCodigo: string | null; clienteNome: string | null; statusAndamento: string };
type VendaParaLigar = { id: string; imovel_id: string | null; cliente_contraparte_id: string | null };

export async function financiamentosLigados(venda: VendaParaLigar): Promise<FinanciamentoLigado[]> {
  const contrapartes = await prisma.transacoes_contrapartes.findMany({ where: { transacao_id: venda.id }, select: { cliente_id: true } });
  const compradores = [...new Set([venda.cliente_contraparte_id, ...contrapartes.map((c) => c.cliente_id)].filter((x): x is string => !!x))];
  const criterios = [
    ...(venda.imovel_id ? [{ andamentos: { some: { imovel_id: venda.imovel_id, excluido: false } } }] : []),
    ...(compradores.length > 0 ? [{ cliente_id: { in: compradores } }, { avaliacoes_clientes: { some: { cliente_id: { in: compradores } } } }] : [])
  ];
  if (criterios.length === 0) return [];
  const avaliacoes = await prisma.avaliacoes.findMany({
    where: { excluido: false, OR: criterios },
    select: {
      id: true,
      id_legado: true,
      status: true,
      clientes: { select: { nome: true } },
      andamentos: { where: { excluido: false }, select: { imovel_id: true, status_andamento: true } }
    }
  });
  return avaliacoes
    .filter((a) => !(venda.imovel_id && a.andamentos.length > 0 && a.andamentos.every((x) => x.imovel_id && x.imovel_id !== venda.imovel_id)))
    .map((a) => {
      const doImovel = a.andamentos.find((x) => x.imovel_id === venda.imovel_id) ?? a.andamentos[0];
      return {
        avaliacaoId: a.id,
        avaliacaoCodigo: a.id_legado,
        clienteNome: a.clientes?.nome ?? null,
        statusAndamento: doImovel?.status_andamento ?? `avaliação ${a.status}`
      };
    });
}

// Distratos (aguardando decisão ou aceitos há pouco) nas vendas ligadas a uma avaliação — para a tela do Financiamento avisar o setor.
export type DistratoDaAvaliacao = { transacaoId: string; codigo: string | null; status: string; condicoes: string; solicitadoEm: Date; decididoEm: Date | null };

export async function distratosDaAvaliacao(avaliacaoId: string): Promise<DistratoDaAvaliacao[]> {
  const desde = new Date(Date.now() - 30 * 86400000);
  const pedidos = await prisma.transacoes_distratos.findMany({
    where: { OR: [{ status: "pendente" }, { status: "aceito", decidido_em: { gte: desde } }] },
    orderBy: { solicitado_em: "desc" },
    take: 50
  });
  if (pedidos.length === 0) return [];
  const vendas = await prisma.transacoes.findMany({
    where: { id: { in: pedidos.map((p) => p.transacao_id) } },
    select: { id: true, id_legado: true, imovel_id: true, cliente_contraparte_id: true }
  });
  const resultado: DistratoDaAvaliacao[] = [];
  for (const v of vendas) {
    if (!(await financiamentosLigados(v)).some((f) => f.avaliacaoId === avaliacaoId)) continue;
    for (const p of pedidos.filter((x) => x.transacao_id === v.id)) {
      resultado.push({ transacaoId: v.id, codigo: v.id_legado, status: p.status, condicoes: p.condicoes, solicitadoEm: p.solicitado_em, decididoEm: p.decidido_em });
    }
  }
  return resultado;
}

type Ator = { parceiroId: string };

async function registrar(tx: Tx, transacaoId: string, ator: Ator, acao: string, dados: Record<string, unknown>) {
  await tx.logs_alteracao.create({
    data: { parceiro_id: ator.parceiroId, entidade_tipo: "transacoes", entidade_id: transacaoId, acao, dados_depois: dados as object }
  });
}

export type Resultado = { ok: true } | { ok: false; erro: string };

export function condicoesValidas(texto: string): string | null {
  const t = texto.trim();
  if (t.length < MINIMO_CARACTERES_CONDICOES) return `Descreva as condições do distrato (pelo menos ${MINIMO_CARACTERES_CONDICOES} caracteres).`;
  if (t.length > 4000) return "O texto das condições está muito longo (máximo 4000 caracteres).";
  return null;
}

// Pedido do corretor: só nas vendas dele (proprietário ou contraparte), em aberto ou finalizadas, e só um por vez.
export async function solicitarDistrato(d: { transacaoId: string; parceiroId: string; condicoes: string }): Promise<Resultado> {
  const erroTexto = condicoesValidas(d.condicoes);
  if (erroTexto) return { ok: false, erro: erroTexto };
  try {
    return await prisma.$transaction(async (tx) => {
      const t = await tx.transacoes.findUnique({
        where: { id: d.transacaoId },
        select: { tipo: true, status: true, andamento: true, excluido: true, corretor_proprietario_id: true, corretor_contraparte_id: true }
      });
      if (!t || t.excluido || t.tipo !== "Compra e Venda") return { ok: false, erro: "Negócio de compra e venda não encontrado." } as const;
      if (t.corretor_proprietario_id !== d.parceiroId && t.corretor_contraparte_id !== d.parceiroId) {
        return { ok: false, erro: "Este negócio não é seu." } as const;
      }
      if (t.status && STATUS_COMPRA_VENDA_CANCELAMENTO.includes(t.status)) return { ok: false, erro: "Este negócio já está em Distrato ou Cancelado." } as const;
      const aberto = await tx.transacoes_distratos.findFirst({ where: { transacao_id: d.transacaoId, status: "pendente" }, select: { id: true } });
      if (aberto) return { ok: false, erro: "Já existe um pedido de distrato aguardando o administrativo." } as const;

      const condicoes = d.condicoes.trim();
      await tx.transacoes_distratos.create({
        data: { transacao_id: d.transacaoId, solicitado_por: d.parceiroId, condicoes, status_anterior: t.status, andamento_anterior: t.andamento }
      });
      await tx.transacoes.update({ where: { id: d.transacaoId }, data: { status: STATUS_PEDIDO_DISTRATO, updated_at: new Date() } });
      await registrar(tx, d.transacaoId, { parceiroId: d.parceiroId }, "distrato_solicitado", { condicoes, status_anterior: t.status });
      return { ok: true } as const;
    });
  } catch {
    // o índice único barra dois pedidos abertos ao mesmo tempo
    return { ok: false, erro: "Não foi possível registrar o pedido agora. Tente novamente." };
  }
}

type Desfecho = "aceito" | "recusado" | "cancelado";

async function encerrarPedido(tx: Tx, transacaoId: string, ator: Ator, desfecho: Desfecho, resposta: string | null): Promise<Resultado> {
  const pedido = await tx.transacoes_distratos.findFirst({ where: { transacao_id: transacaoId, status: "pendente" } });
  if (!pedido) return { ok: false, erro: "Não há pedido de distrato aguardando decisão nesta venda." };
  await tx.transacoes_distratos.update({
    where: { id: pedido.id },
    data: { status: desfecho, decidido_por: ator.parceiroId, decidido_em: new Date(), resposta }
  });
  const venda = await tx.transacoes.findUnique({ where: { id: transacaoId }, select: { status: true } });
  if (desfecho === "aceito") {
    await tx.transacoes.update({ where: { id: transacaoId }, data: { status: "Distrato", andamento: "Cancelado", updated_at: new Date() } });
  } else if (venda?.status === STATUS_PEDIDO_DISTRATO && pedido.status_anterior && pedido.status_anterior !== STATUS_PEDIDO_DISTRATO) {
    // só devolve o que o pedido mudou: se o administrativo já mexeu no status por conta própria, deixa como está
    await tx.transacoes.update({
      where: { id: transacaoId },
      data: { status: pedido.status_anterior, andamento: pedido.andamento_anterior, updated_at: new Date() }
    });
  }
  await registrar(tx, transacaoId, ator, `distrato_${desfecho}`, { resposta, status_anterior: pedido.status_anterior });
  return { ok: true };
}

export async function decidirDistrato(d: { transacaoId: string; parceiroId: string; aceitar: boolean; resposta: string | null }): Promise<Resultado> {
  const resposta = d.resposta?.trim() || null;
  if (!d.aceitar && (!resposta || resposta.length < MINIMO_CARACTERES_CONDICOES)) {
    return { ok: false, erro: `Explique o motivo da recusa (pelo menos ${MINIMO_CARACTERES_CONDICOES} caracteres) — o corretor vai ver.` };
  }
  return prisma.$transaction((tx) => encerrarPedido(tx, d.transacaoId, { parceiroId: d.parceiroId }, d.aceitar ? "aceito" : "recusado", resposta));
}

// O corretor desiste do pedido enquanto ninguém decidiu.
export async function cancelarPedidoDistrato(d: { transacaoId: string; parceiroId: string }): Promise<Resultado> {
  return prisma.$transaction(async (tx) => {
    const pedido = await tx.transacoes_distratos.findFirst({ where: { transacao_id: d.transacaoId, status: "pendente" }, select: { solicitado_por: true } });
    if (!pedido) return { ok: false, erro: "Não há pedido aguardando decisão nesta venda." } as const;
    if (pedido.solicitado_por !== d.parceiroId) return { ok: false, erro: "Só quem pediu o distrato pode cancelar o pedido." } as const;
    return encerrarPedido(tx, d.transacaoId, { parceiroId: d.parceiroId }, "cancelado", null);
  });
}

// Quando o administrativo põe a venda em Distrato ou Cancelado pelo cadastro, o pedido aberto já está atendido.
export async function darPorAtendidoSeCancelada(transacaoId: string, status: string | null, parceiroId: string): Promise<void> {
  if (!status || !STATUS_COMPRA_VENDA_CANCELAMENTO.includes(status)) return;
  await prisma.transacoes_distratos.updateMany({
    where: { transacao_id: transacaoId, status: "pendente" },
    data: { status: "aceito", decidido_por: parceiroId, decidido_em: new Date(), resposta: "Atendido ao mudar o Status da venda." }
  });
}

// ---- avisos (sino do administrativo e do corretor) ----

export type AvisoDistrato = { id: string; titulo: string; detalhe: string; href: string; data: Date; urgente: boolean };

// Administrativo: pedidos aguardando decisão e, para cada financiamento ligado à venda, o aviso de que o distrato vem
// aí (ou foi aceito há pouco). Some sozinho quando o pedido é decidido; o aviso de aceito dura alguns dias.
export async function avisosDeDistratoParaAdm(): Promise<AvisoDistrato[]> {
  const desde = new Date(Date.now() - DIAS_AVISO_RESPOSTA * 86400000);
  const pedidos = await prisma.transacoes_distratos.findMany({
    where: { OR: [{ status: "pendente" }, { status: "aceito", decidido_em: { gte: desde } }] },
    orderBy: { solicitado_em: "desc" },
    take: 30
  });
  if (pedidos.length === 0) return [];
  const vendas = await prisma.transacoes.findMany({
    where: { id: { in: pedidos.map((p) => p.transacao_id) } },
    select: { id: true, id_legado: true, imovel_id: true, cliente_contraparte_id: true, imoveis: { select: { endereco: true } } }
  });
  const porId = new Map(vendas.map((v) => [v.id, v]));
  const nomes = await nomesDe(pedidos.map((p) => p.solicitado_por));
  const avisos: AvisoDistrato[] = [];
  for (const p of pedidos) {
    const v = porId.get(p.transacao_id);
    if (!v) continue;
    const codigo = v.id_legado ?? "venda";
    const endereco = v.imoveis?.endereco ?? "sem endereço";
    const pendente = p.status === "pendente";
    if (pendente) {
      avisos.push({
        id: `distrato-${p.id}`,
        titulo: `Distrato solicitado — ${codigo} · ${endereco}`,
        detalhe: `${nomes.get(p.solicitado_por) ?? "Corretor"}: ${p.condicoes.slice(0, 80)}`,
        href: `/transacoes/${p.transacao_id}`,
        data: p.solicitado_em,
        urgente: true
      });
    }
    for (const f of await financiamentosLigados(v)) {
      avisos.push({
        id: `distrato-fin-${p.id}-${f.avaliacaoId}`,
        titulo: pendente
          ? `Distrato solicitado na venda ligada a este financiamento — ${f.avaliacaoCodigo ?? "avaliação"}`
          : `Distrato aceito na venda ligada a este financiamento — ${f.avaliacaoCodigo ?? "avaliação"}`,
        detalhe: `Venda ${codigo}${f.clienteNome ? ` · ${f.clienteNome}` : ""} · andamento: ${f.statusAndamento}`,
        href: `/financiamento/${f.avaliacaoId}`,
        data: pendente ? p.solicitado_em : (p.decidido_em ?? p.solicitado_em),
        urgente: true
      });
    }
  }
  return avisos;
}

// Corretor: resposta do administrativo aos pedidos dele, nos últimos dias.
export async function avisosDeDistratoParaCorretor(parceiroId: string): Promise<AvisoDistrato[]> {
  const desde = new Date(Date.now() - DIAS_AVISO_RESPOSTA * 86400000);
  const pedidos = await prisma.transacoes_distratos.findMany({
    where: { solicitado_por: parceiroId, status: { in: ["aceito", "recusado"] }, decidido_em: { gte: desde } },
    orderBy: { decidido_em: "desc" },
    take: 10
  });
  if (pedidos.length === 0) return [];
  const vendas = await prisma.transacoes.findMany({ where: { id: { in: pedidos.map((p) => p.transacao_id) } }, select: { id: true, id_legado: true } });
  const codigos = new Map(vendas.map((v) => [v.id, v.id_legado]));
  return pedidos.map((p) => ({
    id: `distrato-resposta-${p.id}`,
    titulo: `Distrato ${p.status === "aceito" ? "aceito" : "recusado"} — ${codigos.get(p.transacao_id) ?? "venda"}`,
    detalhe: p.resposta ? p.resposta.slice(0, 80) : "Veja em Compra e venda.",
    href: "/portal/compra-venda",
    data: p.decidido_em ?? p.solicitado_em,
    urgente: p.status === "recusado"
  }));
}
