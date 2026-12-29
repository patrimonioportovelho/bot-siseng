// Ficha de captação e contrato de gestão com o mesmo controle dos contratos (versões, histórico encadeado, editor em
// blocos), sem PIN: o corretor entra com o próprio acesso e quem pode agir é conferido nas ações.
import { prisma } from "@/lib/prisma";
import { montarDadosGestaoDoc, preencherGestaoDoc, type TipoDocGestao } from "@/lib/documentos/gerar";
import { baixarDocumentoGerado, criarUrlAssinadaDocumentoGerado } from "@/lib/supabase-admin";
import { jsonCanonico, novoEvento, sha256, type Ator } from "@/lib/contratos/cadeia";
import { aplicarEdicao, paragrafosEditaveis, type ItemEditado } from "@/lib/contratos/docx";
import { clausulasMudadas, itensMudados } from "@/lib/contratos/blocos";
import { compararTextos, publicar, ultimaVersao, type Alteracao } from "@/lib/contratos/servico";
import { criarLinkContrato } from "@/lib/contratos/links";
import { trechosAlterados } from "@/lib/gestoes/alteracoes";
import { vencimentoDe } from "@/lib/gestoes/conclusao";
import { candidatosParaJV, sugeridosDaGestao } from "@/lib/gestoes/assinar";
import { clicksignConfigurado, clicksignDeTeste } from "@/lib/clicksign/api";
import type { SignatarioGestao, SignatarioGestaoForm } from "@/lib/gestoes/assinatura-tipos";

type Resp<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

export const DOC_DA_GESTAO = {
  captacao: { modelo: "ficha_captacao", rotulo: "Ficha", titulo: "Ficha de captação" },
  gestao: { modelo: "contrato_gestao", rotulo: "Contrato", titulo: "Contrato de gestão" }
} as const;
export const docDaGestao = (tipo: string) => (tipo === "captacao" ? DOC_DA_GESTAO.captacao : DOC_DA_GESTAO.gestao);

export const documentoDaGestao = (gestaoId: string) => prisma.contratos_cv.findUnique({ where: { gestao_id: gestaoId } });

const texto = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? "")) : []);

async function gestaoBasica(gestaoId: string) {
  return prisma.gestoes.findUnique({ where: { id: gestaoId }, select: { id: true, id_legado: true, tipo: true, excluido: true, prazo_gestao_dias: true } });
}

// o registro de controle, criado na primeira vez
export async function abrirDocumento(ator: Ator, gestaoId: string) {
  const atual = await documentoDaGestao(gestaoId);
  if (atual) return atual;
  const g = await gestaoBasica(gestaoId);
  if (!g || g.excluido) return null;
  return prisma.$transaction(async (tx) => {
    const novo = await tx.contratos_cv.create({ data: { gestao_id: gestaoId, modelo: docDaGestao(g.tipo).modelo, aberto_por: ator.parceiroId } });
    await novoEvento(tx, novo.id, ator, "aberto", { documento: docDaGestao(g.tipo).titulo });
    return novo;
  });
}

async function publicarDaGestao(
  ator: Ator,
  c: { id: string; gestao_id: string | null; versao_atual: number; modelo: string },
  p: { tipo: "minuta" | "definitivo"; origem: "cadastro" | "edicao" | "definitivo"; docxBase: Buffer; dados: Record<string, unknown>; hashDados: string; evento: Record<string, unknown> }
) {
  const g = await gestaoBasica(c.gestao_id!);
  if (!g) return { ok: false as const, erro: "Imóvel não encontrado." };
  const d = docDaGestao(g.tipo);
  return publicar(ator, { ...p, contrato: { ...c, transacao_id: null }, gestao: { id: g.id_legado ?? g.id.slice(0, 8).toUpperCase(), rotulo: d.rotulo, tipoDocumento: d.modelo } });
}

// Primeira versão (ou refeita) a partir do cadastro: é o "padrão" contra o qual as edições são medidas.
export async function gerarDoCadastro(ator: Ator, gestaoId: string): Promise<Resp<{ numero: number }>> {
  const c = await abrirDocumento(ator, gestaoId);
  if (!c) return { ok: false, erro: "Imóvel não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O documento não está em edição." };
  const tipo = c.modelo as TipoDocGestao;
  let dados: Record<string, unknown>;
  let base: Buffer;
  try {
    dados = await montarDadosGestaoDoc(tipo, gestaoId);
    base = await preencherGestaoDoc(tipo, dados);
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não consegui montar o documento." };
  }
  const anterior = await ultimaVersao(c.id);
  // texto mexido à mão pode ser refeito mesmo sem mudança no cadastro
  const padrao = anterior ? await textoPadrao(c.id) : null;
  const editado = !!anterior && !!padrao && jsonCanonico(texto(anterior.texto)) !== jsonCanonico(padrao);
  if (anterior && !editado && jsonCanonico(anterior.dados) === jsonCanonico(dados)) return { ok: false, erro: "O cadastro não mudou e o texto não tem edições a desfazer. Para ajustar o texto, use “Editar texto”." };
  return publicarDaGestao(ator, c, { tipo: "minuta", origem: "cadastro", docxBase: base, dados, hashDados: sha256(jsonCanonico(dados)), evento: { origem: "cadastro", ...(anterior ? { descartou_edicoes: editado } : {}) } });
}

// texto da última versão que saiu do cadastro (o padrão RE/MAX preenchido)
async function textoPadrao(contratoId: string): Promise<string[] | null> {
  const v = await prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: contratoId, origem: "cadastro" }, orderBy: { numero: "desc" }, select: { texto: true } });
  return v ? texto(v.texto) : null;
}

export async function salvarEdicaoGestao(ator: Ator, gestaoId: string, baseNumero: number, itens: ItemEditado[]): Promise<Resp<{ numero: number }>> {
  const c = await documentoDaGestao(gestaoId);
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
  return publicarDaGestao(ator, c, {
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

export async function gerarDefinitivoGestao(ator: Ator, gestaoId: string): Promise<Resp<{ numero: number }>> {
  const c = await documentoDaGestao(gestaoId);
  if (!c) return { ok: false, erro: "Documento não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O documento não está em edição." };
  const ultima = await ultimaVersao(c.id);
  const arquivo = ultima ? await baixarDocumentoGerado(ultima.arquivo_caminho) : null;
  if (!ultima || !arquivo) return { ok: false, erro: "Gere o documento antes." };
  const padrao = await textoPadrao(c.id);
  return publicarDaGestao(ator, c, {
    tipo: "definitivo",
    origem: "definitivo",
    docxBase: arquivo,
    dados: ultima.dados as Record<string, unknown>,
    hashDados: ultima.hash_dados,
    evento: { origem: "definitivo", base: ultima.numero, trechos: padrao ? trechosAlterados(padrao, texto(ultima.texto)).slice(0, 40) : [] }
  });
}

export async function reabrirGestao(ator: Ator, gestaoId: string): Promise<Resp> {
  const c = await documentoDaGestao(gestaoId);
  if (c?.status !== "definitivo") return { ok: false, erro: "Só dá para reabrir um documento pronto que ainda não foi enviado." };
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv.update({ where: { id: c.id }, data: { status: "em_edicao", definitivo_em: null, definitivo_por: null, updated_at: new Date() } });
    await novoEvento(tx, c.id, ator, "reaberto", { de: c.status });
  });
  return { ok: true };
}

export async function abrirVersaoGestao(ator: Ator, gestaoId: string, versaoId: string, formato: "docx" | "pdf"): Promise<Resp<{ url: string }>> {
  const c = await documentoDaGestao(gestaoId);
  const v = c ? await prisma.contratos_cv_versoes.findFirst({ where: { id: versaoId, contrato_id: c.id }, select: { numero: true, arquivo_caminho: true, pdf_caminho: true } }) : null;
  const caminho = v ? (formato === "pdf" ? v.pdf_caminho : v.arquivo_caminho) : null;
  const url = caminho ? await criarUrlAssinadaDocumentoGerado(caminho, 600) : null;
  if (!c || !v || !url) return { ok: false, erro: "Não consegui abrir o arquivo agora." };
  await novoEvento(prisma, c.id, ator, "versao_aberta", { versao: v.numero, formato });
  return { ok: true, url };
}

// link curto (72 horas) para o proprietário ler o PDF da versão atual
export async function linkDoCliente(ator: Ator, gestaoId: string): Promise<Resp<{ url: string }>> {
  const c = await documentoDaGestao(gestaoId);
  const v = c ? await ultimaVersao(c.id) : null;
  if (!c || !v?.pdf_caminho) return { ok: false, erro: "Gere o documento antes." };
  const url = await criarLinkContrato({ contratoId: c.id, versao: v.numero, caminho: v.pdf_caminho, criadoPor: ator.parceiroId, segundos: 60 * 60 * 72 }).catch(() => null);
  if (!url) return { ok: false, erro: "Não consegui gerar o link agora." };
  await novoEvento(prisma, c.id, ator, "link_gerado", { versao: v.numero });
  return { ok: true, url };
}

export type GestaoDocTela = {
  // "associacao" = contrato de associação do corretor (documento do parceiro, sem prazo nem agenda);
  // "administracao" = contrato de administração (documento da administração)
  modo?: "associacao" | "distrato" | "administracao";
  titulo: string;
  modelo: string;
  clicksign: { configurado: boolean; teste: boolean };
  status: string;
  versaoAtual: number;
  assinadoEm: string | null;
  assinadoObs: string | null;
  prazoDias?: number | null;
  vence: string | null;
  versoes: { id: string; numero: number; tipo: string; origem: string; por: string | null; em: string }[];
  // o que está diferente do padrão RE/MAX preenchido com o cadastro
  alteracoes: Alteracao[];
  trechos: string[];
  assinatura: { status: string; temEnvelope: boolean; aviso: string | null; temArquivo: boolean; signatarios: SignatarioGestao[] } | null;
  sugeridos: SignatarioGestaoForm[];
  // só no distrato de associação: o contrato original e o que foi informado na última versão
  distrato?: { original: { data: string; clicksign: string | null } | null; params: { dataSaida: string; contratoData: string; contratoClicksign: string; origem: "sistema" | "informado" } | null; faltas: string[] };
  // quem pode ser escolhido para assinar pela JV (só nos documentos em que a JV assina)
  representantes?: SignatarioGestaoForm[];
  eventos: { seq: number; tipo: string; quem: string | null; ts: string; detalhe: Record<string, unknown> }[];
};

export async function carregarDocumentoGestao(gestaoId: string): Promise<GestaoDocTela | null> {
  const g = await gestaoBasica(gestaoId);
  if (!g) return null;
  const d = docDaGestao(g.tipo);
  const c = await documentoDaGestao(gestaoId);
  const sugeridos = await sugeridosDaGestao(gestaoId);
  const representantes = d.modelo === "contrato_gestao" ? await candidatosParaJV() : undefined;
  const assinadoEm = c?.assinado_em?.toISOString().slice(0, 10) ?? null;
  const base: GestaoDocTela = {
    titulo: d.titulo,
    modelo: d.modelo,
    clicksign: { configurado: clicksignConfigurado(), teste: clicksignDeTeste() },
    status: c?.status ?? "sem_documento",
    versaoAtual: c?.versao_atual ?? 0,
    assinadoEm,
    assinadoObs: c?.assinado_obs ?? null,
    prazoDias: g.prazo_gestao_dias,
    vence: assinadoEm && g.prazo_gestao_dias ? vencimentoDe(assinadoEm, g.prazo_gestao_dias).toISOString().slice(0, 10) : null,
    versoes: [],
    alteracoes: [],
    trechos: [],
    assinatura: null,
    sugeridos,
    representantes,
    eventos: []
  };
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
    alteracoes: mudou ? compararTextos(texto(padrao.texto), texto(atual.texto)).slice(0, 60) : [],
    trechos: mudou ? trechosAlterados(texto(padrao.texto), texto(atual.texto)) : [],
    assinatura: a
      ? { status: a.status, temEnvelope: !!a.envelope_id, aviso: a.aviso, temArquivo: !!a.pdf_assinado_caminho, signatarios: a.signatarios as unknown as SignatarioGestao[] }
      : null,
    eventos: eventos.map((e) => ({ seq: e.seq, tipo: e.tipo, quem: e.ator_nome, ts: e.ts, detalhe: e.detalhe as Record<string, unknown> }))
  };
}
