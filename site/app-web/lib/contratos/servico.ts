import { prisma } from "@/lib/prisma";
import { enviarEmail } from "@/lib/email";
import { montarDadosContratoCompraVenda, preencherContratoCompraVenda, converterSeConfigurado } from "@/lib/documentos/gerar";
import { criarUrlAssinadaDocumentoGerado, subirDocumentoGerado } from "@/lib/supabase-admin";
import { numeroWhatsapp } from "@/lib/whatsapp";
import { verificarPin } from "@/lib/pin";
import { jsonCanonico, novoEvento, sha256, verificarCadeia, type Ator } from "@/lib/contratos/cadeia";
import { conferirContratoCV, type ItemConferencia } from "@/lib/contratos/conferencia";
import { retocarContrato } from "@/lib/contratos/docx";

// Fluxo controlado do Contrato de Compra e Venda no administrativo. Toda operação que muda algo exige o PIN de quem
// age e entra na linha do tempo encadeada. Quem pode agir é decidido nas ações (acesso de edição em Compra e Venda).
type Resp<T = object> = ({ ok: true } & T) | { ok: false; erro: string };
export type { Ator };

export const MAX_CLAUSULAS = 20;
export const MAX_TEXTO_CLAUSULA = 1500;
const VALIDADE_ENVIO_SEG = 60 * 60 * 72;
const VALIDADE_ABRIR_SEG = 60 * 10;

const ROTULOS: Record<string, string> = {
  QualificacaoVendedor: "Vendedor(es)",
  QualificacaoComprador: "Comprador(es)",
  TextoObjetoImovel: "Imóvel",
  ValorTransacao: "Valor da venda",
  CondicoesPagamento: "Condições de pagamento",
  BancoVendedor: "Banco do vendedor",
  CodigoBancoVendedor: "Código do banco do vendedor",
  AgenciaVendedor: "Agência do vendedor",
  ContaVendedor: "Conta do vendedor",
  TipoPixVendedor: "Tipo de PIX do vendedor",
  PixVendedor: "PIX do vendedor",
  Honorarios: "Honorários",
  Chave: "Entrega das chaves",
  Loja: "Loja / foro",
  DataAssinaturaExtenso: "Data do contrato",
  TextoAssinaturas: "Assinaturas das partes",
  TextoAssinaturasCorretores: "Assinaturas dos corretores",
  IdTransacao: "Id da transação"
};

const texto = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(texto).join(" | ");
  if (typeof v === "object") return Object.values(v as Record<string, unknown>).map(texto).join(" · ");
  return String(v);
};
const curto = (v: string, n = 240) => (v.length > n ? `${v.slice(0, n)}…` : v);

export type Mudanca = { campo: string; antes: string; depois: string };

export function compararDados(antes: Record<string, unknown> | null, depois: Record<string, unknown>): Mudanca[] {
  const chaves = [...new Set([...Object.keys(antes ?? {}), ...Object.keys(depois)])];
  return chaves
    .filter((k) => jsonCanonico(antes?.[k]) !== jsonCanonico(depois[k]))
    .map((k) => ({ campo: ROTULOS[k] ?? k, antes: curto(texto(antes?.[k])), depois: curto(texto(depois[k])) }));
}

export type Ajustes = { clausulas: string[] };

export function limparAjustes(entrada: unknown): Ajustes {
  const lista = Array.isArray((entrada as Ajustes | null)?.clausulas) ? (entrada as Ajustes).clausulas : [];
  return { clausulas: lista.map((c) => (typeof c === "string" ? c.replace(/\s+/g, " ").trim() : "")).filter(Boolean) };
}

export type ContratoTela = {
  contrato: null | {
    id: string;
    status: string;
    versaoAtual: number;
    ajustes: Ajustes;
    abertoEm: string;
    abertoPor: string | null;
    definitivoEm: string | null;
    assinadoEm: string | null;
    assinadoObs: string | null;
  };
  conferencia: { itens: ItemConferencia[]; erros: number };
  versoes: { id: string; numero: number; tipo: string; por: string | null; em: string; hashDados: string; sha: string; extensao: string }[];
  eventos: { seq: number; tipo: string; quem: string | null; ts: string; detalhe: Record<string, unknown>; hash: string }[];
  cadeia: { ok: true; eventos: number } | { ok: false; quebraEm: number; motivo: string } | null;
  mudancas: Mudanca[] | null;
  ajustesMudaram: boolean;
  erroDados: string | null;
  edicoes: { quando: string; quem: string | null; o_que: string }[];
  destinatarios: { tipo: "cliente" | "corretor"; id: string; nome: string; papel: string; whatsapp: boolean; email: boolean }[];
  antigos: { id: string; em: string }[];
};

async function nomesDe(ids: (string | null)[]): Promise<Map<string, string>> {
  const lista = [...new Set(ids.filter((x): x is string => !!x))];
  if (!lista.length) return new Map();
  return new Map((await prisma.parceiros.findMany({ where: { id: { in: lista } }, select: { id: true, nome: true } })).map((p) => [p.id, p.nome]));
}

async function participantes(transacaoId: string) {
  const t = await prisma.transacoes.findUnique({
    where: { id: transacaoId },
    select: {
      id: true,
      imovel_id: true,
      id_legado: true,
      imoveis: { select: { endereco: true, imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: { id: true, nome: true, telefone: true, email: true } } } } } },
      transacoes_contrapartes: { orderBy: { ordem: "asc" }, select: { clientes: { select: { id: true, nome: true, telefone: true, email: true } } } },
      parceiros_transacoes_corretor_proprietario_idToparceiros: { select: { id: true, nome: true, telefone: true, email: true } },
      parceiros_transacoes_corretor_contraparte_idToparceiros: { select: { id: true, nome: true, telefone: true, email: true } },
      parceiros_transacoes_parceiro_externo_idToparceiros: { select: { id: true, nome: true, telefone: true, email: true } }
    }
  });
  if (!t) return null;
  const clientes = [
    ...(t.imoveis?.imoveis_proprietarios.map((v) => ({ ...v.clientes, papel: "Vendedor" })) ?? []),
    ...t.transacoes_contrapartes.map((v) => ({ ...v.clientes, papel: "Comprador" }))
  ].map((c) => ({ tipo: "cliente" as const, id: c.id, nome: c.nome, papel: c.papel, telefone: c.telefone, email: c.email }));
  const vistos = new Set<string>();
  const corretores = [
    { p: t.parceiros_transacoes_corretor_proprietario_idToparceiros, papel: "Corretor do vendedor" },
    { p: t.parceiros_transacoes_corretor_contraparte_idToparceiros, papel: "Corretor do comprador" },
    { p: t.parceiros_transacoes_parceiro_externo_idToparceiros, papel: "Parceiro externo" }
  ]
    .filter((x) => x.p && !vistos.has(x.p.id) && vistos.add(x.p.id))
    .map((x) => ({ tipo: "corretor" as const, id: x.p!.id, nome: x.p!.nome, papel: x.papel, telefone: x.p!.telefone, email: x.p!.email }));
  return { t, pessoas: [...clientes, ...corretores] };
}

// Tudo que a tela do bloco "Contrato" precisa.
export async function carregarContrato(transacaoId: string): Promise<ContratoTela> {
  const [conferencia, c, partes, antigos] = await Promise.all([
    conferirContratoCV(transacaoId),
    prisma.contratos_cv.findUnique({ where: { transacao_id: transacaoId } }),
    participantes(transacaoId),
    prisma.documentos_gerados.findMany({ where: { entidade_tipo: "transacao", entidade_id: transacaoId, tipo_documento: "contrato_compra_venda", status: "Sucesso" }, orderBy: { gerado_em: "desc" }, select: { id: true, gerado_em: true } })
  ]);
  const destinatarios = (partes?.pessoas ?? []).map((p) => ({ tipo: p.tipo, id: p.id, nome: p.nome, papel: p.papel, whatsapp: !!numeroWhatsapp((p.telefone ?? "").replace(/\D/g, "")), email: !!p.email?.includes("@") }));
  const base: ContratoTela = {
    contrato: null,
    conferencia,
    versoes: [],
    eventos: [],
    cadeia: null,
    mudancas: null,
    ajustesMudaram: false,
    erroDados: null,
    edicoes: [],
    destinatarios,
    antigos: antigos.map((a) => ({ id: a.id, em: a.gerado_em.toISOString() }))
  };
  if (!c) return base;

  const [versoes, eventos, cadeia] = await Promise.all([
    prisma.contratos_cv_versoes.findMany({ where: { contrato_id: c.id }, orderBy: { numero: "desc" }, select: { id: true, numero: true, tipo: true, criado_por_nome: true, criado_em: true, hash_dados: true, arquivo_sha256: true, extensao: true } }),
    prisma.contratos_cv_eventos.findMany({ where: { contrato_id: c.id }, orderBy: { seq: "desc" }, take: 60 }),
    verificarCadeia(c.id)
  ]);
  const nomes = await nomesDe([c.aberto_por]);
  const ajustes = limparAjustes(c.ajustes);
  const ultima = versoes[0] ? await prisma.contratos_cv_versoes.findUnique({ where: { id: versoes[0].id }, select: { dados: true, ajustes: true, criado_em: true } }) : null;

  // O que mudou nos dados do contrato desde a última versão gerada, e quem mexeu nos cadastros nesse intervalo.
  let mudancas: Mudanca[] | null = null;
  let erroDados: string | null = null;
  try {
    const atuais = await montarDadosContratoCompraVenda(transacaoId);
    mudancas = ultima ? compararDados(ultima.dados as Record<string, unknown>, atuais) : null;
  } catch (e) {
    erroDados = e instanceof Error ? e.message : String(e);
  }
  const ajustesMudaram = !!ultima && jsonCanonico(limparAjustes(ultima.ajustes)) !== jsonCanonico(ajustes);

  let edicoes: ContratoTela["edicoes"] = [];
  if (ultima && partes) {
    const ids = [transacaoId, ...(partes.t.imovel_id ? [partes.t.imovel_id] : []), ...partes.pessoas.filter((p) => p.tipo === "cliente").map((p) => p.id)];
    const logs = await prisma.logs_alteracao.findMany({ where: { entidade_id: { in: ids }, criado_em: { gt: ultima.criado_em }, NOT: { acao: { startsWith: "contrato_cv_" } } }, orderBy: { criado_em: "desc" }, take: 15, select: { criado_em: true, parceiro_id: true, entidade_tipo: true, acao: true } });
    const quem = await nomesDe(logs.map((l) => l.parceiro_id));
    const rot: Record<string, string> = { transacoes: "transação", clientes: "cadastro de cliente", imoveis: "cadastro do imóvel" };
    edicoes = logs.map((l) => ({ quando: l.criado_em.toISOString(), quem: l.parceiro_id ? (quem.get(l.parceiro_id) ?? null) : null, o_que: `${l.acao.replace(/_/g, " ")} (${rot[l.entidade_tipo] ?? l.entidade_tipo})` }));
  }

  return {
    ...base,
    contrato: {
      id: c.id,
      status: c.status,
      versaoAtual: c.versao_atual,
      ajustes,
      abertoEm: c.aberto_em.toISOString(),
      abertoPor: c.aberto_por ? (nomes.get(c.aberto_por) ?? null) : null,
      definitivoEm: c.definitivo_em?.toISOString() ?? null,
      assinadoEm: c.assinado_em ? c.assinado_em.toISOString().slice(0, 10) : null,
      assinadoObs: c.assinado_obs
    },
    versoes: versoes.map((v) => ({ id: v.id, numero: v.numero, tipo: v.tipo, por: v.criado_por_nome, em: v.criado_em.toISOString(), hashDados: v.hash_dados, sha: v.arquivo_sha256, extensao: v.extensao })),
    eventos: eventos.map((e) => ({ seq: e.seq, tipo: e.tipo, quem: e.ator_nome, ts: e.ts, detalhe: e.detalhe as Record<string, unknown>, hash: e.hash })),
    cadeia,
    mudancas,
    ajustesMudaram,
    erroDados,
    edicoes
  };
}

// ---------------------------------------------------------------------------------------------------------
// Operações
// ---------------------------------------------------------------------------------------------------------
async function comPin(ator: Ator, pin: string): Promise<Resp> {
  const r = await verificarPin(ator.parceiroId, pin);
  return r.ok ? { ok: true } : { ok: false, erro: r.erro };
}

async function doProcesso(contratoId: string) {
  return prisma.contratos_cv.findUnique({ where: { id: contratoId } });
}

export async function abrirContrato(ator: Ator, transacaoId: string, pin: string): Promise<Resp<{ id: string }>> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const t = await prisma.transacoes.findUnique({ where: { id: transacaoId }, select: { tipo: true, excluido: true, id_legado: true } });
  if (!t || t.excluido || t.tipo !== "Compra e Venda") return { ok: false, erro: "Transação de Compra e Venda não encontrada." };
  if (await prisma.contratos_cv.findUnique({ where: { transacao_id: transacaoId }, select: { id: true } })) return { ok: false, erro: "Este contrato já foi iniciado. Atualize a página." };
  const c = await prisma.$transaction(async (tx) => {
    const novo = await tx.contratos_cv.create({ data: { transacao_id: transacaoId, aberto_por: ator.parceiroId } });
    await novoEvento(tx, novo.id, ator, "aberto", { transacao: t.id_legado });
    return novo;
  });
  return { ok: true, id: c.id };
}

export async function salvarAjustes(ator: Ator, contratoId: string, clausulas: string[], pin: string): Promise<Resp> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const c = await doProcesso(contratoId);
  if (!c) return { ok: false, erro: "Contrato não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O contrato não está em edição. Reabra para ajustar." };
  if (clausulas.length > MAX_CLAUSULAS) return { ok: false, erro: `No máximo ${MAX_CLAUSULAS} cláusulas adicionais.` };
  if (clausulas.some((x) => x.length > MAX_TEXTO_CLAUSULA)) return { ok: false, erro: `Cada cláusula pode ter até ${MAX_TEXTO_CLAUSULA} caracteres.` };
  const antes = limparAjustes(c.ajustes);
  const depois = limparAjustes({ clausulas });
  if (jsonCanonico(antes) === jsonCanonico(depois)) return { ok: false, erro: "Nada mudou nos ajustes." };
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv.update({ where: { id: c.id }, data: { ajustes: depois as object, updated_at: new Date() } });
    await novoEvento(tx, c.id, ator, "ajustes_editados", { antes: antes.clausulas, depois: depois.clausulas });
  });
  return { ok: true };
}

type DadosVersao = { dados: Record<string, unknown>; hashDados: string; codigo: string };

async function gerarArquivo(c: { id: string; transacao_id: string; ajustes: unknown }, tipo: "minuta" | "definitivo", numero: number, idTransacao: string): Promise<DadosVersao & { buffer: Buffer; extensao: string; sha: string }> {
  const dados = await montarDadosContratoCompraVenda(c.transacao_id);
  const ajustes = limparAjustes(c.ajustes);
  const hashDados = sha256(jsonCanonico({ dados, ajustes }));
  const codigo = (hashDados.slice(0, 12).toUpperCase().match(/.{4}/g) ?? []).join("-");
  const base = await preencherContratoCompraVenda(dados);
  const docx = retocarContrato(base, {
    faixa: tipo === "minuta" ? `MINUTA — VERSÃO ${numero} — NÃO VÁLIDA PARA ASSINATURA` : undefined,
    clausulasAdicionais: ajustes.clausulas,
    verificacao: `SisEng · Contrato ${idTransacao} · ${tipo === "minuta" ? "minuta" : "versão definitiva"} ${numero} · código de verificação ${codigo}`
  });
  const final = await converterSeConfigurado(docx);
  return { dados, hashDados, codigo, buffer: final.buffer, extensao: final.extensao, sha: sha256(final.buffer) };
}

async function criarVersao(ator: Ator, contratoId: string, tipo: "minuta" | "definitivo"): Promise<Resp<{ numero: number; mudancas: number }>> {
  const c = await doProcesso(contratoId);
  if (!c) return { ok: false, erro: "Contrato não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O contrato não está em edição." };
  const conf = await conferirContratoCV(c.transacao_id);
  if (conf.erros > 0) return { ok: false, erro: `Corrija antes de gerar: ${conf.itens.filter((i) => i.nivel === "erro").map((i) => i.texto).join(" ")}` };
  const t = await prisma.transacoes.findUnique({ where: { id: c.transacao_id }, select: { id_legado: true } });
  const idTransacao = t?.id_legado ?? c.transacao_id;
  const numero = c.versao_atual + 1;
  const anterior = c.versao_atual > 0 ? await prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: c.id, numero: c.versao_atual }, select: { dados: true, ajustes: true, hash_dados: true, tipo: true } }) : null;

  let g;
  try {
    g = await gerarArquivo(c, tipo, numero, idTransacao);
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não consegui gerar o documento." };
  }
  if (tipo === "minuta" && anterior?.tipo === "minuta" && anterior.hash_dados === g.hashDados) return { ok: false, erro: `Nada mudou desde a minuta ${c.versao_atual}: não há o que gerar.` };

  const caminho = `contratos-cv/${c.id}/v${numero}-${tipo}.${g.extensao}`;
  await subirDocumentoGerado(caminho, g.buffer, g.extensao === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const mudancas = anterior ? compararDados(anterior.dados as Record<string, unknown>, g.dados) : [];
  const camposAlterados = mudancas.map((m) => m.campo);
  if (anterior && jsonCanonico(limparAjustes(anterior.ajustes)) !== jsonCanonico(limparAjustes(c.ajustes))) camposAlterados.push("Cláusulas adicionais");
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv_versoes.create({ data: { contrato_id: c.id, numero, tipo, criado_por: ator.parceiroId, criado_por_nome: ator.nome, dados: g.dados as object, ajustes: limparAjustes(c.ajustes) as object, hash_dados: g.hashDados, arquivo_caminho: caminho, arquivo_sha256: g.sha, extensao: g.extensao } });
    await tx.contratos_cv.update({
      where: { id: c.id },
      data: { versao_atual: numero, updated_at: new Date(), ...(tipo === "definitivo" ? { status: "definitivo", definitivo_em: new Date(), definitivo_por: ator.parceiroId } : {}) }
    });
    await novoEvento(tx, c.id, ator, tipo === "minuta" ? "minuta_gerada" : "definitivo_gerado", {
      versao: numero,
      codigo: g.codigo,
      hash_dados: g.hashDados,
      arquivo_sha256: g.sha,
      campos_alterados: camposAlterados
    });
  });
  if (tipo === "definitivo") {
    // também aparece na lista de documentos gerados da transação, como os contratos de antes
    await prisma.documentos_gerados.create({ data: { entidade_tipo: "transacao", entidade_id: c.transacao_id, tipo_documento: "contrato_compra_venda", arquivo_caminho: caminho, status: "Sucesso" } }).catch(() => undefined);
  }
  return { ok: true, numero, mudancas: camposAlterados.length };
}

export async function gerarMinuta(ator: Ator, contratoId: string, pin: string): Promise<Resp<{ numero: number; mudancas: number }>> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  return criarVersao(ator, contratoId, "minuta");
}

export async function gerarDefinitivo(ator: Ator, contratoId: string, pin: string): Promise<Resp<{ numero: number; mudancas: number }>> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const c = await doProcesso(contratoId);
  if (!c) return { ok: false, erro: "Contrato não encontrado." };
  if (!(await prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: c.id, tipo: "minuta" }, select: { id: true } }))) return { ok: false, erro: "Gere e revise ao menos uma minuta antes do contrato definitivo." };
  return criarVersao(ator, contratoId, "definitivo");
}

// Link para a equipe abrir uma versão (curto) — fica registrado.
export async function abrirVersao(ator: Ator, contratoId: string, versaoId: string): Promise<Resp<{ url: string }>> {
  const v = await prisma.contratos_cv_versoes.findFirst({ where: { id: versaoId, contrato_id: contratoId }, select: { numero: true, arquivo_caminho: true } });
  if (!v) return { ok: false, erro: "Versão não encontrada." };
  const url = await criarUrlAssinadaDocumentoGerado(v.arquivo_caminho, VALIDADE_ABRIR_SEG);
  if (!url) return { ok: false, erro: "Não consegui abrir o arquivo agora." };
  await novoEvento(prisma, contratoId, ator, "versao_aberta", { versao: v.numero });
  return { ok: true, url };
}

export type DadosEnvio = { whatsappUrl: string | null; mensagem: string; email?: boolean };

// Envio da versão mais recente a um cliente ou corretor da transação, por WhatsApp (devolve o link pronto) ou e-mail.
export async function enviarVersao(
  ator: Ator,
  contratoId: string,
  d: { versaoId: string; tipo: "cliente" | "corretor"; id: string; canal: "whatsapp" | "email" },
  pin: string
): Promise<Resp<DadosEnvio>> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const c = await doProcesso(contratoId);
  if (!c) return { ok: false, erro: "Contrato não encontrado." };
  if (c.status === "cancelado") return { ok: false, erro: "Contrato cancelado: não dá para enviar." };
  const v = await prisma.contratos_cv_versoes.findFirst({ where: { id: d.versaoId, contrato_id: c.id }, select: { id: true, numero: true, tipo: true, arquivo_caminho: true, extensao: true } });
  if (!v) return { ok: false, erro: "Versão não encontrada." };
  if (v.numero !== c.versao_atual) return { ok: false, erro: "Só a versão mais recente pode ser enviada. Atualize a página." };

  const partes = await participantes(c.transacao_id);
  const destino = partes?.pessoas.find((x) => x.tipo === d.tipo && x.id === d.id);
  if (!partes || !destino) return { ok: false, erro: "Esse destinatário não faz parte desta transação." };

  const url = await criarUrlAssinadaDocumentoGerado(v.arquivo_caminho, VALIDADE_ENVIO_SEG);
  if (!url) return { ok: false, erro: "Não consegui gerar o link do documento agora." };
  const primeiro = destino.nome.split(" ")[0];
  const quem = ator.nome.split(" ")[0];
  const endereco = partes.t.imoveis?.endereco ?? "o imóvel";
  const oque = v.tipo === "minuta" ? `a *minuta* do contrato de compra e venda (versão ${v.numero})` : "o *contrato de compra e venda* para assinatura";
  const mensagem = `Olá, ${primeiro}! Aqui é ${quem}, da RE/MAX Engimob. Segue ${oque} do imóvel ${endereco}. Link para ler (vale por 72 horas): ${url}${v.tipo === "minuta" ? "\n\nÉ uma minuta, ainda sujeita a ajustes. Qualquer ponto que queira alterar, é só me avisar." : ""}`;

  if (d.canal === "whatsapp") {
    const numero = numeroWhatsapp((destino.telefone ?? "").replace(/\D/g, ""));
    if (!numero) return { ok: false, erro: `${destino.nome} não tem telefone válido cadastrado.` };
    await novoEvento(prisma, c.id, ator, "versao_enviada", { versao: v.numero, canal: "whatsapp", para: destino.nome, papel: destino.papel });
    return { ok: true, whatsappUrl: `https://wa.me/${numero}?text=${encodeURIComponent(mensagem.replace(/\*/g, "*"))}`, mensagem };
  }

  if (!destino.email?.includes("@")) return { ok: false, erro: `${destino.nome} não tem e-mail cadastrado.` };
  const html = `<div style="font-family: sans-serif; font-size: 14px; color: #1f2937; max-width: 560px;">
    <p>Olá, ${primeiro}!</p>
    <p>Segue ${v.tipo === "minuta" ? `a <strong>minuta</strong> do contrato de compra e venda (versão ${v.numero})` : "o <strong>contrato de compra e venda</strong> para assinatura"} do imóvel ${endereco}.</p>
    <p><a href="${url}" style="display:inline-block;background:#1d1d6b;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Abrir o documento</a></p>
    <p style="color:#6b7280;font-size:12px;">O link vale por 72 horas. ${v.tipo === "minuta" ? "É uma minuta, ainda sujeita a ajustes. " : ""}Enviado por ${ator.nome} — RE/MAX Engimob.</p></div>`;
  const r = await enviarEmail({ to: destino.email, subject: `${v.tipo === "minuta" ? "Minuta" : "Contrato"} de compra e venda — ${endereco}`, html });
  await novoEvento(prisma, c.id, ator, r.ok ? "versao_enviada" : "envio_falhou", { versao: v.numero, canal: "email", para: destino.nome, papel: destino.papel });
  if (!r.ok) return { ok: false, erro: "O e-mail não saiu. Tente de novo ou envie por WhatsApp." };
  return { ok: true, whatsappUrl: null, mensagem, email: true };
}

export async function reabrir(ator: Ator, contratoId: string, motivo: string, pin: string): Promise<Resp> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const m = motivo.replace(/\s+/g, " ").trim();
  if (m.length < 10) return { ok: false, erro: "Explique o motivo (pelo menos 10 caracteres)." };
  const c = await doProcesso(contratoId);
  if (!c) return { ok: false, erro: "Contrato não encontrado." };
  if (c.status !== "definitivo" && c.status !== "cancelado") return { ok: false, erro: "Só dá para reabrir um contrato definitivo ou cancelado." };
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv.update({ where: { id: c.id }, data: { status: "em_edicao", definitivo_em: null, definitivo_por: null, updated_at: new Date() } });
    await novoEvento(tx, c.id, ator, c.status === "cancelado" ? "reativado" : "reaberto", { motivo: m, de: c.status });
  });
  return { ok: true };
}

export async function cancelar(ator: Ator, contratoId: string, motivo: string, pin: string): Promise<Resp> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const m = motivo.replace(/\s+/g, " ").trim();
  if (m.length < 10) return { ok: false, erro: "Explique o motivo (pelo menos 10 caracteres)." };
  const c = await doProcesso(contratoId);
  if (!c || c.status === "assinado" || c.status === "cancelado") return { ok: false, erro: "Este contrato não pode ser cancelado." };
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv.update({ where: { id: c.id }, data: { status: "cancelado", updated_at: new Date() } });
    await novoEvento(tx, c.id, ator, "cancelado", { motivo: m, de: c.status });
  });
  return { ok: true };
}

export async function marcarAssinado(ator: Ator, contratoId: string, dataAssinatura: string, obs: string, pin: string): Promise<Resp> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataAssinatura)) return { ok: false, erro: "Informe a data em que foi assinado." };
  const c = await doProcesso(contratoId);
  if (!c || c.status !== "definitivo") return { ok: false, erro: "Só o contrato definitivo pode ser marcado como assinado." };
  const o = obs.replace(/\s+/g, " ").trim().slice(0, 500);
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv.update({ where: { id: c.id }, data: { status: "assinado", assinado_em: new Date(`${dataAssinatura}T00:00:00.000Z`), assinado_por: ator.parceiroId, assinado_obs: o || null, updated_at: new Date() } });
    await novoEvento(tx, c.id, ator, "assinado_manual", { data: dataAssinatura, obs: o || null, versao: c.versao_atual });
  });
  return { ok: true };
}
