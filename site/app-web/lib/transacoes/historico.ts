import { prisma } from "@/lib/prisma";
import { formatDataCalendario, formatMoeda, formatPercentual } from "@/lib/format";

// Aba "Histórico" da transação: quem alterou o quê e quando, a partir do que o sistema já registra (logs_alteracao).
// Só leitura.
export type ItemHistorico = { id: string; quando: string; quem: string | null; acao: string; detalhes: string[] };

export type Tipo = "texto" | "moeda" | "percentual" | "data" | "simnao" | "pessoa" | "loja" | "troca" | "lista";
const CAMPOS_TRANSACAO: [string, string, Tipo][] = [
  ["tipo", "Tipo", "texto"],
  ["status", "Status", "texto"],
  ["andamento", "Andamento do contrato", "texto"],
  ["valor_transacao", "Valor da transação", "moeda"],
  ["data_cadastro", "Data do cadastro", "data"],
  ["data_assinatura", "Data de assinatura", "data"],
  ["data_vencimento", "Fim do contrato", "data"],
  ["dia_vencimento", "Dia de vencimento", "texto"],
  ["prazo_contrato_meses", "Prazo (meses)", "texto"],
  ["finalidade_locacao", "Finalidade", "texto"],
  ["forma_pagamento", "Forma de pagamento", "texto"],
  ["garantia", "Garantia", "texto"],
  ["valor_caucao", "Valor da caução", "moeda"],
  ["pg_caucao", "Pagamento da caução", "texto"],
  ["encargos", "Encargos", "lista"],
  ["iptu", "IPTU", "moeda"],
  ["trsd", "TRSD", "moeda"],
  ["condominio", "Condomínio", "moeda"],
  ["chave", "Entrega das chaves", "texto"],
  ["porc_honorario", "Honorário", "percentual"],
  ["porc_corretor_proprietario", "% corretor do proprietário", "percentual"],
  ["porc_corretor_contraparte", "% corretor da contraparte", "percentual"],
  ["porc_imobiliaria", "% imobiliária", "percentual"],
  ["porc_parceria", "% parceria", "percentual"],
  ["tem_parceria", "Tem parceria", "simnao"],
  ["status_honorario", "Status do honorário", "texto"],
  ["corretor_proprietario_id", "Corretor do proprietário", "pessoa"],
  ["corretor_contraparte_id", "Corretor da contraparte", "pessoa"],
  ["parceiro_externo_id", "Parceiro externo", "pessoa"],
  ["loja_id", "Loja", "loja"],
  ["imovel_id", "Imóvel", "troca"],
  ["cliente_id", "Cliente proprietário", "troca"],
  ["cliente_contraparte_id", "Cliente interessado", "troca"],
  ["boleto_emitido", "Boleto emitido", "simnao"],
  ["tem_vistoria", "Tem vistoria", "simnao"],
  ["arquivo_vistoria_url", "Arquivo da vistoria", "troca"],
  ["pasta_url", "Pasta", "troca"],
  ["observacao", "Observação", "texto"],
  ["excluido", "Cadastro apagado", "simnao"]
];
const CAMPOS_MOVIMENTACAO: [string, string, Tipo][] = [
  ["descricao", "Descrição", "texto"],
  ["valor", "Valor", "moeda"],
  ["vencimento", "Vencimento", "data"],
  ["status_pagamento", "Situação", "texto"],
  ["data_pagamento", "Data do pagamento", "data"],
  ["forma_pagamento", "Forma de pagamento", "texto"]
];

const ACOES: Record<string, string> = {
  criar: "Cadastrou",
  editar: "Editou o cadastro",
  excluir: "Apagou",
  status_pagamento: "Mudou a situação do pagamento",
  editar_data_pagamento: "Mudou a data do pagamento",
  atualizar_status: "Mudou o status",
  gerar_movimentacao: "Gerou lançamento no Financeiro",
  criar_via_portal: "Cadastrou pelo portal",
  criar_via_portal_locacao: "Cadastrou pelo portal do corretor",
  criar_via_portal_compra_venda: "Cadastrou pelo portal do corretor",
  criar_locacao_via_portal: "Cadastrou pelo portal do corretor",
  sincronizar_via_portal_compra_venda: "Atualizado pelo portal do corretor",
  enviar_email_locacao: "Enviou e-mail da locação",
  enviar_email_compra_venda: "Enviou e-mail da venda",
  contrato_cv_abrir: "Iniciou o contrato",
  contrato_cv_minuta: "Gerou minuta do contrato",
  contrato_cv_editar_texto: "Editou o texto da minuta",
  contrato_cv_definitivo: "Gerou o contrato definitivo",
  contrato_cv_ver: "Abriu o arquivo do contrato",
  contrato_cv_enviar: "Enviou o contrato",
  contrato_cv_reabrir: "Reabriu o contrato",
  contrato_cv_cancelar: "Cancelou o contrato",
  contrato_cv_assinado: "Marcou o contrato como assinado",
  contrato_cv_ajustes: "Ajustou o contrato",
  distrato_solicitado: "Solicitou o distrato",
  distrato_aceito: "Aceitou o pedido de distrato",
  distrato_recusado: "Recusou o pedido de distrato",
  distrato_cancelado: "Cancelou o pedido de distrato",
  apagar: "Apagou",
  marcar_no_mapa: "Marcou o ponto no mapa",
  tirar_do_mapa: "Tirou do mapa",
  cadastrar_administracao: "Cadastrou a administração",
  email_administracao_enviado: "Enviou e-mail da administração",
  email_locacao_enviado: "Enviou e-mail da locação",
  email_compra_venda_enviado: "Enviou e-mail da venda",
  gerar_compra_venda: "Cadastrou a venda",
  gerar_locacao: "Cadastrou a locação",
  estudo_mercado: "Gerou o estudo de mercado",
  preencheu_pela_planilha_do_ilist: "Preencheu área e cômodos pela planilha do iList",
  gerar_proposta_compra_venda: "Fez a proposta",
  editar_proposta_compra_venda: "Alterou a proposta"
};

// Pedido de distrato: mostra as condições (ou a resposta do administrativo) escritas no momento.
function textosDoDistrato(depois: unknown): string[] {
  const o = depois && typeof depois === "object" ? (depois as Record<string, unknown>) : {};
  const t = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return [t(o.condicoes) ? `Condições: ${t(o.condicoes)}` : null, t(o.resposta) ? `Resposta: ${t(o.resposta)}` : null].filter((x): x is string => !!x);
}

const vazio = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
const chave = (v: unknown) => (vazio(v) ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

const CAMPOS_ADMINISTRACAO: [string, string, Tipo][] = [
  ["status", "Status", "texto"],
  ["valor_transacao", "Valor da transação", "moeda"],
  ["data_entrada", "Data de entrada", "data"],
  ["data_assinatura", "Data de assinatura", "data"],
  ["prazo_contrato_meses", "Prazo (meses)", "texto"],
  ["porc_honorario", "Honorário", "percentual"],
  ["tx_administracao", "Taxa de administração", "percentual"],
  ["valor_cliente", "Valor líquido do cliente", "moeda"],
  ["valor_administracao", "Valor da administração", "moeda"],
  ["iptu", "IPTU", "moeda"],
  ["tem_condominio", "Tem condomínio", "simnao"],
  ["condominio", "Condomínio", "moeda"],
  ["agua", "Água", "texto"],
  ["uc_caerd", "UC Caerd", "texto"],
  ["energia", "Energia", "texto"],
  ["uc_energisa", "UC Energisa", "texto"],
  ["parceiro_id", "Corretor", "pessoa"],
  ["loja_id", "Loja", "loja"],
  ["imovel_id", "Imóvel", "troca"],
  ["cliente_id", "Cliente proprietário", "troca"],
  ["tem_vistoria", "Tem vistoria", "simnao"],
  ["arquivo_vistoria_url", "Arquivo da vistoria", "troca"],
  ["pasta_url", "Pasta", "troca"],
  ["observacao", "Observação", "texto"],
  ["excluido", "Cadastro apagado", "simnao"]
];

export async function historicoDaTransacao(transacaoId: string, movimentacaoIds: string[]): Promise<ItemHistorico[]> {
  const [logs, assinaturas] = await Promise.all([historicoDe(transacaoId, movimentacaoIds, CAMPOS_TRANSACAO), assinaturasExternas(transacaoId)]);
  return [...logs, ...assinaturas].sort((a, b) => b.quando.localeCompare(a.quando));
}

const DOCUMENTO_ASSINADO: Record<string, string> = {
  contrato: "Contrato assinado",
  preliminar: "Contrato preliminar assinado",
  aditivo: "Aditivo assinado",
  distrato: "Distrato assinado",
  complemento: "Assinatura complementar do contrato",
  versao_anterior: "Versão anterior do contrato assinada"
};
const dataHora = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

// Contratos assinados fora do fluxo do sistema (pastas antigas): quem assinou, como e quando.
async function assinaturasExternas(transacaoId: string): Promise<ItemHistorico[]> {
  const docs = await prisma.contratos_assinaturas_externas.findMany({ where: { transacao_id: transacaoId } });
  return docs.map((d) => {
    const signatarios = (d.signatarios ?? []) as { nome: string; papel: string; assinado_em: string | null }[];
    return {
      id: d.id,
      quando: d.finalizado_em.toISOString(),
      quem: d.plataforma,
      acao: signatarios.every((s) => s.assinado_em) ? (DOCUMENTO_ASSINADO[d.tipo] ?? "Documento assinado") : "Documento encerrado sem todas as assinaturas",
      detalhes: [
        d.titulo,
        `Enviado em ${dataHora(d.criado_em)} · ${signatarios.filter((s) => s.assinado_em).length} de ${signatarios.length} assinaram`,
        ...signatarios.map((s) => `${s.nome} (${s.papel}): ${s.assinado_em ? `assinou em ${dataHora(new Date(s.assinado_em))}` : "não assinou"}`)
      ]
    };
  });
}
export const historicoDaAdministracao = (admId: string, movimentacaoIds: string[]) => historicoDe(admId, movimentacaoIds, CAMPOS_ADMINISTRACAO);

export async function historicoDe(entidadeId: string, movimentacaoIds: string[], campos: [string, string, Tipo][]): Promise<ItemHistorico[]> {
  const logs = await prisma.logs_alteracao.findMany({
    where: { entidade_id: { in: [entidadeId, ...movimentacaoIds] } },
    orderBy: { criado_em: "desc" },
    take: 200,
    select: { id: true, criado_em: true, parceiro_id: true, entidade_tipo: true, entidade_id: true, acao: true, dados_antes: true, dados_depois: true }
  });
  if (!logs.length) return [];

  // nomes de quem fez e das pessoas/lojas citadas nas mudanças
  const ids = new Set<string>();
  for (const l of logs) {
    if (l.parceiro_id) ids.add(l.parceiro_id);
    for (const lado of [l.dados_antes, l.dados_depois]) {
      const o = lado as Record<string, unknown> | null;
      for (const k of ["corretor_proprietario_id", "corretor_contraparte_id", "parceiro_externo_id", "parceiro_id"]) if (typeof o?.[k] === "string") ids.add(o[k] as string);
    }
  }
  const [parceiros, lojas] = await Promise.all([prisma.parceiros.findMany({ where: { id: { in: [...ids] } }, select: { id: true, nome: true } }), prisma.lojas.findMany({ select: { id: true, nome: true } })]);
  const nomes = new Map(parceiros.map((p) => [p.id, p.nome]));
  const nomeLoja = new Map(lojas.map((l) => [l.id, l.nome]));

  const mostrar = (v: unknown, tipo: Tipo): string => {
    if (vazio(v)) return "(vazio)";
    if (tipo === "moeda") return formatMoeda(Number(v));
    if (tipo === "percentual") return `${formatPercentual(Number(v))}%`;
    if (tipo === "data") return formatDataCalendario(new Date(String(v)));
    if (tipo === "simnao") return v === true || v === "true" ? "Sim" : "Não";
    if (tipo === "pessoa") return nomes.get(String(v)) ?? "(outra pessoa)";
    if (tipo === "loja") return nomeLoja.get(String(v)) ?? "(outra loja)";
    if (tipo === "lista") return (v as unknown[]).join(", ");
    const t = String(v);
    return t.length > 120 ? `${t.slice(0, 120)}…` : t;
  };

  const diferencas = (campos: [string, string, Tipo][], antes: unknown, depois: unknown): string[] => {
    if (!antes || !depois || typeof antes !== "object" || typeof depois !== "object") return [];
    const a = antes as Record<string, unknown>;
    const d = depois as Record<string, unknown>;
    return campos
      .filter(([k]) => k in a && k in d && chave(a[k]) !== chave(d[k]))
      .map(([k, rotulo, tipo]) => (tipo === "troca" ? `${rotulo}: alterado` : `${rotulo}: ${mostrar(a[k], tipo)} → ${mostrar(d[k], tipo)}`));
  };

  return logs.map((l) => {
    const movimentacao = l.entidade_id !== entidadeId;
    const base = l.acao.startsWith("gerar_") && !ACOES[l.acao] ? "Gerou documento" : (ACOES[l.acao] ?? l.acao.replace(/_/g, " "));
    // lançamentos gerados de uma vez ficam registrados com o id da própria transação
    const emLote = !movimentacao && l.acao === "criar" && (l.entidade_tipo === "movimentacoes" || l.entidade_tipo === "pagamentos");
    if (emLote) {
      const quantidade = (l.dados_depois as { quantidade?: number } | null)?.quantidade;
      return {
        id: l.id,
        quando: l.criado_em.toISOString(),
        quem: l.parceiro_id ? (nomes.get(l.parceiro_id) ?? null) : null,
        acao: "Gerou lançamentos no financeiro",
        detalhes: quantidade ? [`${quantidade} lançamento(s)`] : []
      };
    }
    return {
      id: l.id,
      quando: l.criado_em.toISOString(),
      quem: l.parceiro_id ? (nomes.get(l.parceiro_id) ?? null) : null,
      acao: movimentacao ? `${base} · lançamento financeiro` : base,
      detalhes: l.acao.startsWith("distrato_") ? textosDoDistrato(l.dados_depois) : diferencas(movimentacao ? CAMPOS_MOVIMENTACAO : campos, l.dados_antes, l.dados_depois)
    };
  });
}
