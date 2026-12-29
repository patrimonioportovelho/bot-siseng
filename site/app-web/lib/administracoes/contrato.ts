// Contrato de administração com o mesmo controle dos contratos (versões, histórico encadeado, editor de texto) e
// assinatura pela Clicksign. O documento pertence à administração; só o administrativo mexe.
import { prisma } from "@/lib/prisma";
import { montarDadosAdmDoc, preencherAdmDoc } from "@/lib/documentos/gerar";
import { baixarDocumentoGerado, criarUrlAssinadaDocumentoGerado } from "@/lib/supabase-admin";
import { jsonCanonico, novoEvento, sha256, type Ator } from "@/lib/contratos/cadeia";
import { aplicarEdicao, paragrafosEditaveis, type ItemEditado } from "@/lib/contratos/docx";
import { clausulasMudadas, itensMudados } from "@/lib/contratos/blocos";
import { compararTextos, publicar, ultimaVersao } from "@/lib/contratos/servico";
import { criarLinkContrato } from "@/lib/contratos/links";
import { trechosAlterados } from "@/lib/gestoes/alteracoes";
import { candidatosParaJV, sugeridosDaAdministracao } from "@/lib/gestoes/assinar";
import { clicksignConfigurado, clicksignDeTeste } from "@/lib/clicksign/api";
import type { GestaoDocTela } from "@/lib/gestoes/documento";

type Resp<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

const MODELO = "contrato_administracao";
const TITULO = "Contrato de administração";

const texto = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? "")) : []);

export const documentoDaAdministracao = (admId: string) => prisma.contratos_cv.findUnique({ where: { adm_imovel_id: admId } });

const basica = (admId: string) => prisma.adm_imoveis.findUnique({ where: { id: admId }, select: { id: true, id_legado: true, excluido: true } });

// impede = o contrato sairia quebrado; avisos = sai, mas com espaço em branco no texto ou sem como assinar
export async function faltasDaAdministracao(admId: string): Promise<{ impede: string[]; avisos: string[] }> {
  const a = await prisma.adm_imoveis.findUnique({
    where: { id: admId },
    select: {
      porc_honorario: true,
      tx_administracao: true,
      imoveis: {
        select: {
          matricula: true,
          inscricao: true,
          descricao: true,
          imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: { nome: true, cpf: true, cnpj: true, endereco: true, email: true, banco_id: true, agencia: true, conta: true, pix: true } } } }
        }
      }
    }
  });
  if (!a) return { impede: ["administração não encontrada"], avisos: [] };
  const donos = a.imoveis.imoveis_proprietarios.map((v) => v.clientes);
  const impede: string[] = [];
  if (!donos.length) impede.push("proprietário no cadastro do imóvel");
  if (a.porc_honorario == null) impede.push("% de honorário (aba Comissionamento)");
  if (a.tx_administracao == null) impede.push("taxa de administração (aba Comissionamento)");
  const avisos: string[] = [];
  if (!a.imoveis.matricula) avisos.push("matrícula do imóvel");
  if (!a.imoveis.inscricao) avisos.push("inscrição do imóvel");
  if (!a.imoveis.descricao) avisos.push("descrição do imóvel");
  for (const d of donos) {
    const f: string[] = [];
    if (!d.cpf && !d.cnpj) f.push("CPF/CNPJ");
    if (!d.endereco) f.push("endereço");
    if (!d.email) f.push("e-mail");
    if (f.length) avisos.push(`${f.join(", ")} de ${d.nome}`);
  }
  const primeiro = donos[0];
  if (primeiro && !primeiro.pix && !(primeiro.agencia && primeiro.conta)) avisos.push(`dados bancários ou Pix de ${primeiro.nome}`);
  return { impede, avisos };
}

// o registro de controle, criado na primeira vez
export async function abrirDocumento(ator: Ator, admId: string) {
  const atual = await documentoDaAdministracao(admId);
  if (atual) return atual;
  const a = await basica(admId);
  if (!a || a.excluido) return null;
  return prisma.$transaction(async (tx) => {
    const novo = await tx.contratos_cv.create({ data: { adm_imovel_id: admId, modelo: MODELO, aberto_por: ator.parceiroId } });
    await novoEvento(tx, novo.id, ator, "aberto", { documento: TITULO });
    return novo;
  });
}

async function publicarDaAdministracao(
  ator: Ator,
  c: { id: string; adm_imovel_id: string | null; versao_atual: number; modelo: string },
  p: { tipo: "minuta" | "definitivo"; origem: "cadastro" | "edicao" | "definitivo"; docxBase: Buffer; dados: Record<string, unknown>; hashDados: string; evento: Record<string, unknown> }
) {
  const a = await basica(c.adm_imovel_id!);
  if (!a) return { ok: false as const, erro: "Administração não encontrada." };
  return publicar(ator, { ...p, contrato: { ...c, transacao_id: null }, administracao: { id: a.id_legado ?? a.id.slice(0, 8).toUpperCase(), rotulo: "Contrato de administração", tipoDocumento: MODELO } });
}

// Primeira versão (ou refeita) a partir do cadastro: é o "padrão" contra o qual as edições são medidas.
export async function gerarDoCadastro(ator: Ator, admId: string): Promise<Resp<{ numero: number }>> {
  const faltas = await faltasDaAdministracao(admId);
  if (faltas.impede.length) return { ok: false, erro: `Complete o cadastro antes de gerar o contrato. Falta: ${faltas.impede.join(", ")}.` };
  const c = await abrirDocumento(ator, admId);
  if (!c) return { ok: false, erro: "Administração não encontrada." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O documento não está em edição." };
  let dados: Record<string, unknown>;
  let base: Buffer;
  try {
    dados = await montarDadosAdmDoc(admId);
    base = await preencherAdmDoc(dados);
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não consegui montar o documento." };
  }
  const anterior = await ultimaVersao(c.id);
  // texto mexido à mão pode ser refeito mesmo sem mudança no cadastro
  const padrao = anterior ? await textoPadrao(c.id) : null;
  const editado = !!anterior && !!padrao && jsonCanonico(texto(anterior.texto)) !== jsonCanonico(padrao);
  if (anterior && !editado && jsonCanonico(anterior.dados) === jsonCanonico(dados)) return { ok: false, erro: "O cadastro não mudou e o texto não tem edições a desfazer. Para ajustar o texto, use “Editar texto”." };
  return publicarDaAdministracao(ator, c, { tipo: "minuta", origem: "cadastro", docxBase: base, dados, hashDados: sha256(jsonCanonico(dados)), evento: { origem: "cadastro", ...(anterior ? { descartou_edicoes: editado } : {}) } });
}

async function textoPadrao(contratoId: string): Promise<string[] | null> {
  const v = await prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: contratoId, origem: "cadastro" }, orderBy: { numero: "desc" }, select: { texto: true } });
  return v ? texto(v.texto) : null;
}

export async function salvarEdicao(ator: Ator, admId: string, baseNumero: number, itens: ItemEditado[]): Promise<Resp<{ numero: number }>> {
  const c = await documentoDaAdministracao(admId);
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
  return publicarDaAdministracao(ator, c, {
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

export async function gerarDefinitivo(ator: Ator, admId: string): Promise<Resp<{ numero: number }>> {
  const c = await documentoDaAdministracao(admId);
  if (!c) return { ok: false, erro: "Documento não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O documento não está em edição." };
  const ultima = await ultimaVersao(c.id);
  const arquivo = ultima ? await baixarDocumentoGerado(ultima.arquivo_caminho) : null;
  if (!ultima || !arquivo) return { ok: false, erro: "Gere o documento antes." };
  const padrao = await textoPadrao(c.id);
  return publicarDaAdministracao(ator, c, {
    tipo: "definitivo",
    origem: "definitivo",
    docxBase: arquivo,
    dados: ultima.dados as Record<string, unknown>,
    hashDados: ultima.hash_dados,
    evento: { origem: "definitivo", base: ultima.numero, trechos: padrao ? trechosAlterados(padrao, texto(ultima.texto)).slice(0, 40) : [] }
  });
}

export async function reabrir(ator: Ator, admId: string): Promise<Resp> {
  const c = await documentoDaAdministracao(admId);
  if (c?.status !== "definitivo") return { ok: false, erro: "Só dá para reabrir um documento pronto que ainda não foi enviado." };
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv.update({ where: { id: c.id }, data: { status: "em_edicao", definitivo_em: null, definitivo_por: null, updated_at: new Date() } });
    await novoEvento(tx, c.id, ator, "reaberto", { de: c.status });
  });
  return { ok: true };
}

export async function abrirVersao(ator: Ator, admId: string, versaoId: string, formato: "docx" | "pdf"): Promise<Resp<{ url: string }>> {
  const c = await documentoDaAdministracao(admId);
  const v = c ? await prisma.contratos_cv_versoes.findFirst({ where: { id: versaoId, contrato_id: c.id }, select: { numero: true, arquivo_caminho: true, pdf_caminho: true } }) : null;
  const caminho = v ? (formato === "pdf" ? v.pdf_caminho : v.arquivo_caminho) : null;
  const url = caminho ? await criarUrlAssinadaDocumentoGerado(caminho, 600) : null;
  if (!c || !v || !url) return { ok: false, erro: "Não consegui abrir o arquivo agora." };
  await novoEvento(prisma, c.id, ator, "versao_aberta", { versao: v.numero, formato });
  return { ok: true, url };
}

// link curto (72 horas) para o proprietário ler o PDF da versão atual
export async function linkDoProprietario(ator: Ator, admId: string): Promise<Resp<{ url: string }>> {
  const c = await documentoDaAdministracao(admId);
  const v = c ? await ultimaVersao(c.id) : null;
  if (!c || !v?.pdf_caminho) return { ok: false, erro: "Gere o documento antes." };
  const url = await criarLinkContrato({ contratoId: c.id, versao: v.numero, caminho: v.pdf_caminho, criadoPor: ator.parceiroId, segundos: 60 * 60 * 72 }).catch(() => null);
  if (!url) return { ok: false, erro: "Não consegui gerar o link agora." };
  await novoEvento(prisma, c.id, ator, "link_gerado", { versao: v.numero });
  return { ok: true, url };
}

export async function carregarDocumentoAdministracao(admId: string): Promise<GestaoDocTela> {
  const [c, sugeridos, representantes] = await Promise.all([documentoDaAdministracao(admId), sugeridosDaAdministracao(admId), candidatosParaJV()]);
  const base: GestaoDocTela = {
    modo: "administracao",
    titulo: TITULO,
    modelo: MODELO,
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
    assinatura: a ? { status: a.status, temEnvelope: !!a.envelope_id, aviso: a.aviso, temArquivo: !!a.pdf_assinado_caminho, signatarios: a.signatarios as unknown as NonNullable<GestaoDocTela["assinatura"]>["signatarios"] } : null,
    eventos: eventos.map((e) => ({ seq: e.seq, tipo: e.tipo, quem: e.ator_nome, ts: e.ts, detalhe: e.detalhe as Record<string, unknown> }))
  };
}

// O que o portal do corretor mostra: só a situação e quem já assinou (o arquivo leva dados bancários do proprietário).
export async function situacaoDoContrato(admId: string) {
  const c = await documentoDaAdministracao(admId);
  const a = c ? await prisma.contratos_cv_assinaturas.findFirst({ where: { contrato_id: c.id, status: { in: ["enviado", "assinado"] } }, orderBy: { criado_em: "desc" }, select: { signatarios: true } }) : null;
  const lista = (a?.signatarios ?? []) as unknown as { nome: string; papel: string; assinado_em?: string | null; recusou?: string | null }[];
  return {
    status: c?.status ?? "sem_documento",
    assinadoEm: c?.assinado_em?.toISOString().slice(0, 10) ?? null,
    signatarios: lista.map((s) => ({ nome: s.nome, papel: s.papel, assinadoEm: s.assinado_em ?? null, recusou: !!s.recusou }))
  };
}
