// Contrato de associação do corretor e do corretor estagiário com o mesmo controle dos contratos (versões, histórico
// encadeado, editor de texto) e assinatura pela Clicksign. O documento pertence ao parceiro; só o administrativo mexe.
import { prisma } from "@/lib/prisma";
import { montarDadosAssociacaoDoc, montarDadosDistratoAssociacao, preencherAssociacaoDoc, preencherDistratoAssociacao, type ParametrosDistrato, type TipoDocAssociacao } from "@/lib/documentos/gerar";
import { baixarDocumentoGerado, criarUrlAssinadaDocumentoGerado } from "@/lib/supabase-admin";
import { jsonCanonico, novoEvento, sha256, type Ator } from "@/lib/contratos/cadeia";
import { aplicarEdicao, paragrafosEditaveis, type ItemEditado } from "@/lib/contratos/docx";
import { clausulasMudadas, itensMudados } from "@/lib/contratos/blocos";
import { compararTextos, publicar, ultimaVersao, type Alteracao } from "@/lib/contratos/servico";
import { criarLinkContrato } from "@/lib/contratos/links";
import { trechosAlterados } from "@/lib/gestoes/alteracoes";
import { candidatosParaJV, sugeridosDoParceiro } from "@/lib/gestoes/assinar";
import { clicksignConfigurado, clicksignDeTeste } from "@/lib/clicksign/api";
import type { GestaoDocTela } from "@/lib/gestoes/documento";

type Resp<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

export const DOC_DO_PARCEIRO = {
  Corretor: { modelo: "contrato_associacao_corretor", titulo: "Contrato de associação do corretor" },
  "Corretor Estagiário": { modelo: "contrato_associacao_corretor_estagiario", titulo: "Contrato de associação do corretor estagiário" }
} as const;
export type FuncaoComContrato = keyof typeof DOC_DO_PARCEIRO;
export const funcaoTemContrato = (funcao: string): funcao is FuncaoComContrato => funcao in DOC_DO_PARCEIRO;

// "associacao" = o contrato de associação; "distrato" = o distrato dele (só Corretor). Os dois são documentos do parceiro.
export type Qual = "associacao" | "distrato";
// o distrato de cada função tem o seu modelo (o do estagiário cita as cláusulas do contrato de estágio)
export const DISTRATO_DA_FUNCAO = {
  Corretor: { modelo: "distrato_associacao_corretor", titulo: "Distrato do contrato de associação do corretor" },
  "Corretor Estagiário": { modelo: "distrato_associacao_corretor_estagiario", titulo: "Distrato do contrato de associação do corretor estagiário" }
} as const;
const MODELOS_DISTRATO = Object.values(DISTRATO_DA_FUNCAO).map((d) => d.modelo);
export const ehDistrato = (modelo: string) => MODELOS_DISTRATO.includes(modelo as never);
const tituloDoDistrato = (modelo: string) => Object.values(DISTRATO_DA_FUNCAO).find((d) => d.modelo === modelo)?.titulo ?? "Distrato do contrato de associação";

const texto = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? "")) : []);

export async function parceiroBasico(parceiroId: string) {
  return prisma.parceiros.findUnique({ where: { id: parceiroId }, select: { id: true, nome: true, funcao: true } });
}

// o contrato "ativo" do parceiro é o do modelo da função atual
export async function documentoDoParceiro(parceiroId: string, qual: Qual = "associacao") {
  if (qual === "distrato") {
    const f = await parceiroBasico(parceiroId);
    // quem ainda está na função usa o distrato dela; depois de assinado a função muda e vale o mais recente
    if (f && funcaoTemContrato(f.funcao)) return prisma.contratos_cv.findUnique({ where: { parceiro_id_modelo: { parceiro_id: parceiroId, modelo: DISTRATO_DA_FUNCAO[f.funcao].modelo } } });
    return prisma.contratos_cv.findFirst({ where: { parceiro_id: parceiroId, modelo: { in: MODELOS_DISTRATO } }, orderBy: { aberto_em: "desc" } });
  }
  const p = await parceiroBasico(parceiroId);
  if (!p || !funcaoTemContrato(p.funcao)) return null;
  return prisma.contratos_cv.findUnique({ where: { parceiro_id_modelo: { parceiro_id: parceiroId, modelo: DOC_DO_PARCEIRO[p.funcao].modelo } } });
}

// O que falta no cadastro para o contrato sair completo (os campos entram no texto do contrato).
export async function faltasDoCadastro(parceiroId: string): Promise<string[]> {
  const p = await prisma.parceiros.findUnique({ where: { id: parceiroId }, include: { lojas: { select: { cidade: true, estado: true } } } });
  if (!p) return ["parceiro não encontrado"];
  const f: string[] = [];
  if (!p.cpf) f.push("CPF");
  if (!p.data_nascimento) f.push("data de nascimento");
  if (!p.estado_civil) f.push("estado civil");
  if (!p.endereco) f.push("endereço");
  if (!p.email) f.push("e-mail");
  if (!p.telefone) f.push("telefone");
  if (p.funcao === "Corretor" && !p.creci) f.push("CRECI");
  if (!p.data_entrada) f.push("data de entrada");
  if (p.fee == null) f.push("fee");
  if (p.porc_proprietario == null) f.push("% proprietário");
  if (p.porc_interessado == null) f.push("% interessado");
  if (p.dia_fee == null) f.push("dia do fee");
  if (!p.lojas?.cidade || !p.lojas?.estado) f.push("cidade e estado da loja");
  return f;
}

// o registro de controle, criado na primeira vez
export async function abrirDocumento(ator: Ator, parceiroId: string, qual: Qual = "associacao") {
  const atual = await documentoDoParceiro(parceiroId, qual);
  if (atual) return atual;
  const p = await parceiroBasico(parceiroId);
  if (!p || !funcaoTemContrato(p.funcao)) return null;
  const d = qual === "distrato" ? DISTRATO_DA_FUNCAO[p.funcao] : DOC_DO_PARCEIRO[p.funcao];
  return prisma.$transaction(async (tx) => {
    const novo = await tx.contratos_cv.create({ data: { parceiro_id: parceiroId, modelo: d.modelo, aberto_por: ator.parceiroId } });
    await novoEvento(tx, novo.id, ator, "aberto", { documento: d.titulo });
    return novo;
  });
}

async function publicarDoParceiro(
  ator: Ator,
  c: { id: string; parceiro_id: string | null; versao_atual: number; modelo: string },
  p: { tipo: "minuta" | "definitivo"; origem: "cadastro" | "edicao" | "definitivo"; docxBase: Buffer; dados: Record<string, unknown>; hashDados: string; evento: Record<string, unknown> }
) {
  const parc = await parceiroBasico(c.parceiro_id!);
  if (!parc) return { ok: false as const, erro: "Parceiro não encontrado." };
  return publicar(ator, { ...p, contrato: { ...c, transacao_id: null }, parceiro: { id: parc.nome, rotulo: ehDistrato(c.modelo) ? "Distrato de associação" : "Contrato de associação", tipoDocumento: c.modelo } });
}

// O que o distrato precisa para sair: o contrato original (no sistema, ou confirmado pelo administrativo) e a data de saída.
export type EntradaDistrato = { dataSaida: string; contratoData: string; contratoClicksign: string; confirmado: boolean };
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const dataValida = (v: string) => ISO.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());

// o contrato de associação assinado que já está no sistema (data da assinatura e número na Clicksign, se foi por lá)
export async function contratoOriginalNoSistema(parceiroId: string): Promise<{ data: string; clicksign: string | null } | null> {
  const c = await prisma.contratos_cv.findFirst({ where: { parceiro_id: parceiroId, modelo: { in: ["contrato_associacao_corretor", "contrato_associacao_corretor_estagiario"] }, status: "assinado" }, orderBy: { assinado_em: "desc" }, select: { id: true, assinado_em: true } });
  if (!c?.assinado_em) return null;
  const a = await prisma.contratos_cv_assinaturas.findFirst({ where: { contrato_id: c.id, status: "assinado" }, orderBy: { criado_em: "desc" }, select: { envelope_id: true } });
  return { data: c.assinado_em.toISOString().slice(0, 10), clicksign: a?.envelope_id ?? null };
}

async function faltasDoDistrato(parceiroId: string): Promise<string[]> {
  const p = await prisma.parceiros.findUnique({ where: { id: parceiroId }, include: { lojas: { select: { cidade: true, estado: true } } } });
  if (!p) return ["parceiro não encontrado"];
  const f: string[] = [];
  if (!p.cpf) f.push("CPF");
  if (!p.estado_civil) f.push("estado civil");
  if (!p.endereco) f.push("endereço");
  if (p.funcao === "Corretor" && !p.creci) f.push("CRECI");
  if (!p.lojas?.cidade || !p.lojas?.estado) f.push("cidade e estado da loja");
  return f;
}

async function validarDistrato(ator: Ator, parceiroId: string, e: EntradaDistrato | undefined): Promise<Resp<{ params: ParametrosDistrato }>> {
  const p = await parceiroBasico(parceiroId);
  if (!p || !funcaoTemContrato(p.funcao)) return { ok: false, erro: "O distrato de associação está disponível só para Corretor e Corretor Estagiário." };
  if (!e || !dataValida(e.dataSaida)) return { ok: false, erro: "Informe a data de saída do corretor." };
  const faltas = await faltasDoDistrato(parceiroId);
  if (faltas.length) return { ok: false, erro: `Complete o cadastro antes de gerar o distrato. Falta: ${faltas.join(", ")}.` };
  const original = await contratoOriginalNoSistema(parceiroId);
  let params: ParametrosDistrato;
  if (original) {
    params = { dataSaida: e.dataSaida, contratoData: original.data, contratoClicksign: e.contratoClicksign.trim() || original.clicksign || "", origem: "sistema" };
  } else {
    if (!e.confirmado) return { ok: false, erro: "Só dá para fazer o distrato de quem já tinha contrato de associação. Confirme que o contrato existe e informe quando foi assinado." };
    if (!dataValida(e.contratoData)) return { ok: false, erro: "Informe a data em que o contrato de associação foi assinado." };
    params = { dataSaida: e.dataSaida, contratoData: e.contratoData, contratoClicksign: e.contratoClicksign.trim(), origem: "informado", confirmadoPor: ator.nome };
  }
  if (params.contratoData > params.dataSaida) return { ok: false, erro: "A data de saída não pode ser anterior à assinatura do contrato de associação." };
  return { ok: true, params };
}

export async function gerarDoCadastro(ator: Ator, parceiroId: string, qual: Qual = "associacao", entrada?: EntradaDistrato): Promise<Resp<{ numero: number }>> {
  // o distrato só nasce depois de confirmado que havia contrato: nada é aberto (nem registrado) antes disso
  let params: ParametrosDistrato | undefined;
  if (qual === "distrato") {
    const v = await validarDistrato(ator, parceiroId, entrada);
    if (!v.ok) return v;
    params = v.params;
  }
  const c = await abrirDocumento(ator, parceiroId, qual);
  if (!c) return { ok: false, erro: qual === "distrato" ? "O distrato de associação está disponível só para Corretor e Corretor Estagiário." : "Este cadastro não usa contrato de associação (só Corretor e Corretor Estagiário)." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O documento não está em edição." };
  let dados: Record<string, unknown>;
  let base: Buffer;
  let origem: Record<string, unknown> = {};
  try {
    if (params) {
      origem = { contrato_original: params.origem, contrato_data: params.contratoData, data_saida: params.dataSaida, ...(params.confirmadoPor ? { confirmado_por: params.confirmadoPor } : {}) };
      dados = await montarDadosDistratoAssociacao(parceiroId, params);
      base = await preencherDistratoAssociacao(c.modelo, dados);
    } else {
      const faltas = await faltasDoCadastro(parceiroId);
      if (faltas.length) return { ok: false, erro: `Complete o cadastro antes de gerar o contrato. Falta: ${faltas.join(", ")}.` };
      const tipo = c.modelo as TipoDocAssociacao;
      dados = await montarDadosAssociacaoDoc(tipo, parceiroId);
      base = await preencherAssociacaoDoc(tipo, dados);
    }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não consegui montar o documento." };
  }
  const anterior = await ultimaVersao(c.id);
  // texto mexido à mão pode ser refeito mesmo sem mudança no cadastro
  const padrao = anterior ? await textoPadrao(c.id) : null;
  const editado = !!anterior && !!padrao && jsonCanonico(texto(anterior.texto)) !== jsonCanonico(padrao);
  if (anterior && !editado && jsonCanonico(anterior.dados) === jsonCanonico(dados)) return { ok: false, erro: qual === "distrato" ? "Nada mudou e o texto não tem edições a desfazer. Para ajustar o texto, use “Editar texto”." : "O cadastro não mudou e o texto não tem edições a desfazer. Para ajustar o texto, use “Editar texto”." };
  return publicarDoParceiro(ator, c, { tipo: "minuta", origem: "cadastro", docxBase: base, dados, hashDados: sha256(jsonCanonico(dados)), evento: { origem: "cadastro", ...origem, ...(anterior ? { descartou_edicoes: editado } : {}) } });
}

async function textoPadrao(contratoId: string): Promise<string[] | null> {
  const v = await prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: contratoId, origem: "cadastro" }, orderBy: { numero: "desc" }, select: { texto: true } });
  return v ? texto(v.texto) : null;
}

export async function salvarEdicao(ator: Ator, parceiroId: string, baseNumero: number, itens: ItemEditado[], qual: Qual = "associacao"): Promise<Resp<{ numero: number }>> {
  const c = await documentoDoParceiro(parceiroId, qual);
  if (!c) return { ok: false, erro: "Documento não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O documento não está em edição. Reabra para editar." };
  if (c.versao_atual !== baseNumero) return { ok: false, erro: "Uma versão nova foi salva enquanto você editava. Feche o editor e abra de novo." };
  const base = await ultimaVersao(c.id);
  const arquivo = base ? await baixarDocumentoGerado(base.arquivo_caminho) : null;
  if (!base || !arquivo) return { ok: false, erro: "Não consegui abrir o arquivo da versão atual." };
  let r;
  try {
    r = aplicarEdicao(arquivo, itens);
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não consegui aplicar a edição." };
  }
  if (r.resumo.alterados + r.resumo.incluidos + r.resumo.removidos + r.resumo.movidos === 0) return { ok: false, erro: "Nada mudou no texto." };
  const antes = paragrafosEditaveis(arquivo).map((p) => p.texto);
  const padrao = await textoPadrao(c.id);
  return publicarDoParceiro(ator, c, {
    tipo: "minuta",
    origem: "edicao",
    docxBase: r.docx,
    dados: base.dados as Record<string, unknown>,
    hashDados: base.hash_dados,
    evento: {
      origem: "edicao",
      base: base.numero,
      ...r.resumo,
      lugares: [...clausulasMudadas(antes, r.texto), ...itensMudados(antes, r.texto)].slice(0, 30),
      trechos: padrao ? trechosAlterados(padrao, r.texto).slice(0, 40) : []
    }
  });
}

export async function gerarDefinitivo(ator: Ator, parceiroId: string, qual: Qual = "associacao"): Promise<Resp<{ numero: number }>> {
  const c = await documentoDoParceiro(parceiroId, qual);
  if (!c) return { ok: false, erro: "Documento não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O documento não está em edição." };
  const ultima = await ultimaVersao(c.id);
  const arquivo = ultima ? await baixarDocumentoGerado(ultima.arquivo_caminho) : null;
  if (!ultima || !arquivo) return { ok: false, erro: "Gere o documento antes." };
  const padrao = await textoPadrao(c.id);
  return publicarDoParceiro(ator, c, {
    tipo: "definitivo",
    origem: "definitivo",
    docxBase: arquivo,
    dados: ultima.dados as Record<string, unknown>,
    hashDados: ultima.hash_dados,
    evento: { origem: "definitivo", base: ultima.numero, trechos: padrao ? trechosAlterados(padrao, texto(ultima.texto)).slice(0, 40) : [] }
  });
}

export async function reabrir(ator: Ator, parceiroId: string, qual: Qual = "associacao"): Promise<Resp> {
  const c = await documentoDoParceiro(parceiroId, qual);
  if (c?.status !== "definitivo") return { ok: false, erro: "Só dá para reabrir um documento pronto que ainda não foi enviado." };
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv.update({ where: { id: c.id }, data: { status: "em_edicao", definitivo_em: null, definitivo_por: null, updated_at: new Date() } });
    await novoEvento(tx, c.id, ator, "reaberto", { de: c.status });
  });
  return { ok: true };
}

export async function abrirVersao(ator: Ator, parceiroId: string, versaoId: string, formato: "docx" | "pdf", qual: Qual = "associacao"): Promise<Resp<{ url: string }>> {
  const c = await documentoDoParceiro(parceiroId, qual);
  const v = c ? await prisma.contratos_cv_versoes.findFirst({ where: { id: versaoId, contrato_id: c.id }, select: { numero: true, arquivo_caminho: true, pdf_caminho: true } }) : null;
  const caminho = v ? (formato === "pdf" ? v.pdf_caminho : v.arquivo_caminho) : null;
  const url = caminho ? await criarUrlAssinadaDocumentoGerado(caminho, 600) : null;
  if (!c || !v || !url) return { ok: false, erro: "Não consegui abrir o arquivo agora." };
  await novoEvento(prisma, c.id, ator, "versao_aberta", { versao: v.numero, formato });
  return { ok: true, url };
}

// link curto (72 horas) para o corretor ler o PDF da versão atual
export async function linkDoAssociado(ator: Ator, parceiroId: string, qual: Qual = "associacao"): Promise<Resp<{ url: string }>> {
  const c = await documentoDoParceiro(parceiroId, qual);
  const v = c ? await ultimaVersao(c.id) : null;
  if (!c || !v?.pdf_caminho) return { ok: false, erro: "Gere o documento antes." };
  const url = await criarLinkContrato({ contratoId: c.id, versao: v.numero, caminho: v.pdf_caminho, criadoPor: ator.parceiroId, segundos: 60 * 60 * 72 }).catch(() => null);
  if (!url) return { ok: false, erro: "Não consegui gerar o link agora." };
  await novoEvento(prisma, c.id, ator, "link_gerado", { versao: v.numero });
  return { ok: true, url };
}

export async function carregarDocumento(parceiroId: string, qual: Qual = "associacao"): Promise<GestaoDocTela | null> {
  const p = await parceiroBasico(parceiroId);
  if (!p) return null;
  const c = await documentoDoParceiro(parceiroId, qual);
  if (qual === "associacao" && !funcaoTemContrato(p.funcao)) return null;
  if (qual === "distrato" && !c && !funcaoTemContrato(p.funcao)) return null;
  const d = qual === "distrato" ? (c ? { modelo: c.modelo, titulo: tituloDoDistrato(c.modelo) } : DISTRATO_DA_FUNCAO[p.funcao as FuncaoComContrato]) : DOC_DO_PARCEIRO[p.funcao as FuncaoComContrato];
  const base: GestaoDocTela = {
    modo: qual,
    titulo: d.titulo,
    modelo: d.modelo,
    clicksign: { configurado: clicksignConfigurado(), teste: clicksignDeTeste() },
    status: c?.status ?? "sem_documento",
    versaoAtual: c?.versao_atual ?? 0,
    assinadoEm: c?.assinado_em?.toISOString().slice(0, 10) ?? null,
    assinadoObs: c?.assinado_obs ?? null,
    prazoDias: undefined,
    vence: null,
    versoes: [],
    alteracoes: [],
    trechos: [],
    assinatura: null,
    sugeridos: await sugeridosDoParceiro(parceiroId),
    representantes: await candidatosParaJV(),
    eventos: []
  };
  if (qual === "distrato") {
    const ultima = c ? await ultimaVersao(c.id) : null;
    const params = (ultima?.dados as { Params?: ParametrosDistrato } | null)?.Params ?? null;
    base.distrato = { original: await contratoOriginalNoSistema(parceiroId), params, faltas: await faltasDoDistrato(parceiroId) };
  }
  if (!c) return base;
  const [versoes, eventos, a] = await Promise.all([
    prisma.contratos_cv_versoes.findMany({ where: { contrato_id: c.id }, orderBy: { numero: "desc" }, select: { id: true, numero: true, tipo: true, origem: true, criado_por_nome: true, criado_em: true, texto: true } }),
    prisma.contratos_cv_eventos.findMany({ where: { contrato_id: c.id }, orderBy: { seq: "desc" }, take: 60 }),
    prisma.contratos_cv_assinaturas.findFirst({ where: { contrato_id: c.id, status: { in: ["enviado", "assinado"] } }, orderBy: { criado_em: "desc" } })
  ]);
  const padrao = versoes.find((v) => v.origem === "cadastro");
  const atual = versoes[0];
  const mudou = padrao && atual && padrao.id !== atual.id;
  return {
    ...base,
    versoes: versoes.map((v) => ({ id: v.id, numero: v.numero, tipo: v.tipo, origem: v.origem, por: v.criado_por_nome, em: v.criado_em.toISOString() })),
    alteracoes: mudou ? (compararTextos(texto(padrao.texto), texto(atual.texto)).slice(0, 60) as Alteracao[]) : [],
    trechos: mudou ? trechosAlterados(texto(padrao.texto), texto(atual.texto)) : [],
    assinatura: a ? { status: a.status, temEnvelope: !!a.envelope_id, aviso: a.aviso, temArquivo: !!a.pdf_assinado_caminho, signatarios: a.signatarios as unknown as NonNullable<GestaoDocTela["assinatura"]>["signatarios"] } : null,
    eventos: eventos.map((e) => ({ seq: e.seq, tipo: e.tipo, quem: e.ator_nome, ts: e.ts, detalhe: e.detalhe as Record<string, unknown> }))
  };
}
