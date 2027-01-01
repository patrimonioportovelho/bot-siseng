import { prisma } from "@/lib/prisma";
import { registrarNaTransacao } from "@/lib/transacoes/contrato-assinado";
import { enviarEmail } from "@/lib/email";
import { formatMoeda } from "@/lib/format";
import { montarDadosContrato, preencherContrato, converterSeConfigurado } from "@/lib/documentos/gerar";
import { MODELOS_CONTRATO, modeloDaTransacao, type ModeloContrato } from "@/lib/contratos/modelos";
import { baixarDocumentoGerado, criarUrlAssinadaDocumentoGerado, subirDocumentoGerado } from "@/lib/supabase-admin";
import { numeroWhatsapp } from "@/lib/whatsapp";
import { verificarPin } from "@/lib/pin";
import { jsonCanonico, novoEvento, sha256, verificarCadeia, type Ator } from "@/lib/contratos/cadeia";
import { conferirContrato, type ItemConferencia } from "@/lib/contratos/conferencia";
import { aplicarEdicao, paragrafosEditaveis, retocarContrato, type ItemEditado } from "@/lib/contratos/docx";
import { docxParaPdf } from "@/lib/contratos/pdf";
import { clausulasMudadas, itensMudados, semNumero } from "@/lib/contratos/blocos";
import { clicksignConfigurado, clicksignDeTeste } from "@/lib/clicksign/api";
import { criarLinkContrato } from "@/lib/contratos/links";
import { incluirImobiliaria, type Signatario, type SignatarioForm } from "@/lib/contratos/signatarios";
import { NOME_DA_IMOBILIARIA, REPRESENTANTE_DA_IMOBILIARIA } from "@/lib/contratos/jv";

// Fluxo controlado dos contratos (compra e venda e locação sem administração) no administrativo. Toda operação que muda algo exige o PIN de quem
// age e entra na linha do tempo encadeada. Quem pode agir é decidido nas ações (acesso de edição em Compra e Venda).
//
// Cada versão guarda o .docx (que é a base da próxima edição), o PDF, o texto de todos os parágrafos (para comparar
// versões) e um código de verificação calculado sobre esse texto.
type Resp<T = object> = ({ ok: true } & T) | { ok: false; erro: string };
export type { Ator, ItemEditado };

const VALIDADE_ENVIO_SEG = 60 * 60 * 72;
const VALIDADE_ABRIR_SEG = 60 * 10;
const MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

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
  IdTransacao: "Id da transação",
  TipoCliente: "Locador(es)",
  TipoClienteCliente1: "Locatário(s)",
  EnderecoImovel: "Endereço do imóvel",
  TipoImovel: "Tipo do imóvel",
  PrazoContrato: "Prazo (meses)",
  DataAssinatura: "Início da locação",
  DataVencimento: "Término da locação",
  DiaVencimento: "Dia de vencimento",
  FormaPagamento: "Forma de pagamento",
  TextoFinalidadeLocacao: "Finalidade",
  Encargos: "Encargos",
  Garantia: "Garantia",
  ValorCaucao: "Valor da caução",
  PgCaucao: "Pagamento da caução",
  Observacao: "Observação"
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

export function compararDados(antes: Record<string, unknown> | null, depois: Record<string, unknown>, rotuloValor = "Valor da venda"): Mudanca[] {
  const chaves = [...new Set([...Object.keys(antes ?? {}), ...Object.keys(depois)])];
  return chaves
    .filter((k) => jsonCanonico(antes?.[k]) !== jsonCanonico(depois[k]))
    .map((k) => ({ campo: k === "ValorTransacao" ? rotuloValor : (ROTULOS[k] ?? k), antes: curto(texto(antes?.[k])), depois: curto(texto(depois[k])) }));
}

// Diferença linha a linha entre dois textos (versões do contrato): trechos que mudaram, entraram ou saíram.
export type Alteracao = { antes: string; depois: string };
export function compararTextos(antes: string[], depois: string[]): Alteracao[] {
  const n = antes.length;
  const m = depois.length;
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = antes[i] === depois[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const trechos: { tirados: string[]; postos: string[] }[] = [{ tirados: [], postos: [] }];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && antes[i] === depois[j]) {
      trechos.push({ tirados: [], postos: [] });
      i++;
      j++;
    } else if (j < m && (i >= n || t[i][j + 1] >= t[i + 1][j])) trechos[trechos.length - 1].postos.push(depois[j++]);
    else trechos[trechos.length - 1].tirados.push(antes[i++]);
  }
  // o que só mudou de lugar ou de número não é mudança de texto (isso aparece como "cláusula tal passou a ser a tal")
  const saiu = new Map<string, number>();
  for (const x of trechos) for (const l of x.tirados) saiu.set(semNumero(l), (saiu.get(semNumero(l)) ?? 0) + 1);
  const casados = new Map<string, number>();
  for (const x of trechos)
    x.postos = x.postos.filter((l) => {
      const k = semNumero(l);
      if (!saiu.get(k)) return true;
      saiu.set(k, saiu.get(k)! - 1);
      casados.set(k, (casados.get(k) ?? 0) + 1);
      return false;
    });
  for (const x of trechos)
    x.tirados = x.tirados.filter((l) => {
      const k = semNumero(l);
      if (!casados.get(k)) return true;
      casados.set(k, casados.get(k)! - 1);
      return false;
    });
  return trechos.flatMap((x) => Array.from({ length: Math.max(x.tirados.length, x.postos.length) }, (_, k) => ({ antes: curto(x.tirados[k] ?? "", 400), depois: curto(x.postos[k] ?? "", 400) })));
}

async function textoDoArquivo(caminho: string): Promise<string[] | null> {
  const arquivo = await baixarDocumentoGerado(caminho);
  return arquivo ? paragrafosEditaveis(arquivo).map((p) => p.texto) : null;
}
const textoDe = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? "")) : []);
const codigoDoTexto = (t: string[]) => (sha256(jsonCanonico(t)).slice(0, 12).toUpperCase().match(/.{4}/g) ?? []).join("-");

export type VersaoTela = {
  id: string;
  numero: number;
  tipo: string;
  origem: string;
  por: string | null;
  em: string;
  codigo: string | null;
  temPdf: boolean;
  alteracoes: Alteracao[] | null;
  // o que mudou de lugar em relação à versão anterior (cláusulas renumeradas e itens movidos)
  lugares: string[];
};

export type EdicaoCadastro = { quando: string; quem: string | null; o_que: string; detalhes: string[] };

export type ContratoTela = {
  modelo: ModeloContrato;
  assinatura: AssinaturaTela | null;
  contrato: null | {
    id: string;
    status: string;
    versaoAtual: number;
    abertoEm: string;
    abertoPor: string | null;
    definitivoEm: string | null;
    assinadoEm: string | null;
    assinadoObs: string | null;
  };
  conferencia: { itens: ItemConferencia[]; erros: number };
  versoes: VersaoTela[];
  eventos: { seq: number; tipo: string; quem: string | null; ts: string; detalhe: Record<string, unknown>; hash: string }[];
  cadeia: { ok: true; eventos: number } | { ok: false; quebraEm: number; motivo: string } | null;
  // o cadastro (transação, clientes, imóvel) mudou depois da última versão gerada?
  cadastro: { mudancas: Mudanca[]; erroDados: string | null; edicoes: EdicaoCadastro[] } | null;
  destinatarios: { tipo: "cliente" | "corretor"; id: string; nome: string; papel: string; whatsapp: boolean; email: boolean }[];
  antigos: { id: string; em: string }[];
};

async function nomesDe(ids: (string | null)[]): Promise<Map<string, string>> {
  const lista = [...new Set(ids.filter((x): x is string => !!x))];
  if (!lista.length) return new Map();
  return new Map((await prisma.parceiros.findMany({ where: { id: { in: lista } }, select: { id: true, nome: true } })).map((p) => [p.id, p.nome]));
}

async function participantes(transacaoId: string, modelo: ModeloContrato) {
  const m = MODELOS_CONTRATO[modelo];
  const t = await prisma.transacoes.findUnique({
    where: { id: transacaoId },
    select: {
      id: true,
      imovel_id: true,
      id_legado: true,
      imoveis: { select: { endereco: true, imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: { id: true, nome: true, telefone: true, email: true, cpf: true, data_nascimento: true } } } } } },
      transacoes_contrapartes: { orderBy: { ordem: "asc" }, select: { clientes: { select: { id: true, nome: true, telefone: true, email: true, cpf: true, data_nascimento: true } } } },
      parceiros_transacoes_corretor_proprietario_idToparceiros: { select: { id: true, nome: true, telefone: true, email: true, cpf: true, data_nascimento: true } },
      parceiros_transacoes_corretor_contraparte_idToparceiros: { select: { id: true, nome: true, telefone: true, email: true, cpf: true, data_nascimento: true } },
      parceiros_transacoes_parceiro_externo_idToparceiros: { select: { id: true, nome: true, telefone: true, email: true, cpf: true, data_nascimento: true } }
    }
  });
  if (!t) return null;
  const clientes = [
    ...(t.imoveis?.imoveis_proprietarios.map((v) => ({ ...v.clientes, papel: m.dono as string })) ?? []),
    ...t.transacoes_contrapartes.map((v) => ({ ...v.clientes, papel: m.outro as string }))
  ].map((c) => ({ tipo: "cliente" as const, id: c.id, nome: c.nome, papel: c.papel, telefone: c.telefone, email: c.email, cpf: c.cpf, nascimento: c.data_nascimento }));
  const vistos = new Set<string>();
  const corretores = [
    { p: t.parceiros_transacoes_corretor_proprietario_idToparceiros, papel: m.corretorDono as string },
    { p: t.parceiros_transacoes_corretor_contraparte_idToparceiros, papel: m.corretorOutro as string },
    { p: t.parceiros_transacoes_parceiro_externo_idToparceiros, papel: "Parceiro externo" }
  ]
    .filter((x) => x.p && !vistos.has(x.p.id) && vistos.add(x.p.id))
    .map((x) => ({ tipo: "corretor" as const, id: x.p!.id, nome: x.p!.nome, papel: x.papel, telefone: x.p!.telefone, email: x.p!.email, cpf: x.p!.cpf, nascimento: x.p!.data_nascimento }));
  return { t, pessoas: [...clientes, ...corretores] };
}

// Campos da transação que mais pesam no contrato: quem mexeu e quando fica explícito.
const CAMPOS_TRANSACAO: Record<string, { rotulo: string; moeda?: boolean }> = {
  valor_transacao: { rotulo: "Valor da venda", moeda: true },
  porc_honorario: { rotulo: "Honorário (%)" },
  chave: { rotulo: "Entrega das chaves" },
  data_assinatura: { rotulo: "Data de assinatura" },
  status: { rotulo: "Status" },
  prazo_contrato_meses: { rotulo: "Prazo (meses)" },
  dia_vencimento: { rotulo: "Dia de vencimento" },
  data_vencimento: { rotulo: "Término" },
  valor_caucao: { rotulo: "Valor da caução", moeda: true },
  garantia: { rotulo: "Garantia" }
};
function valorLog(v: unknown, moeda?: boolean) {
  if (v === null || v === undefined || v === "") return "(vazio)";
  if (moeda) return formatMoeda(Number(v));
  return String(v).slice(0, 80);
}
function mudancasDoLog(entidade: string, antes: unknown, depois: unknown, rotuloValor: string): string[] {
  if (entidade !== "transacoes" || !antes || !depois || typeof antes !== "object" || typeof depois !== "object") return [];
  const a = antes as Record<string, unknown>;
  const d = depois as Record<string, unknown>;
  return Object.entries(CAMPOS_TRANSACAO)
    .filter(([k]) => jsonCanonico(a[k]) !== jsonCanonico(d[k]))
    .map(([k, c]) => `${k === "valor_transacao" ? rotuloValor : c.rotulo}: ${valorLog(a[k], c.moeda)} → ${valorLog(d[k], c.moeda)}`);
}

export type AssinaturaTela = {
  configurado: boolean;
  teste: boolean;
  sugeridos: SignatarioForm[];
  envio: { status: string; versao: number; em: string; por: string | null; aviso: string | null; temPdf: boolean; signatarios: Signatario[] } | null;
  // campos do cadastro que mudaram depois do definitivo: enquanto houver algum, o envio fica travado
  pendente: string[];
};

// O que mudou no cadastro depois do contrato definitivo e não passou por ele. "Editar texto" mantém os dados da minuta,
// por isso o definitivo também registra o cadastro do momento em que foi gerado: quem gerou já tinha visto o aviso.
export async function cadastroPendente(c: { id: string; modelo: string; transacao_id: string; versao_atual: number }): Promise<string[]> {
  const m = MODELOS_CONTRATO[modeloDe(c)];
  const versao = await prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: c.id, numero: c.versao_atual }, select: { dados: true } });
  const atual = await montarDadosContrato(m.tipoDocumento, c.transacao_id);
  const mudancas = compararDados((versao?.dados ?? null) as Record<string, unknown> | null, atual, m.rotuloValor);
  if (!mudancas.length) return [];
  const gerado = await prisma.contratos_cv_eventos.findFirst({ where: { contrato_id: c.id, tipo: "definitivo_gerado" }, orderBy: { seq: "desc" }, select: { detalhe: true } });
  const conferido = (gerado?.detalhe as { hash_cadastro?: string } | null | undefined)?.hash_cadastro;
  return conferido === sha256(jsonCanonico(atual)) ? [] : mudancas.map((x) => x.campo);
}


async function assinaturaDaTela(contratoId: string, partes: Awaited<ReturnType<typeof participantes>>, m: (typeof MODELOS_CONTRATO)[ModeloContrato]): Promise<AssinaturaTela> {
  const a = await prisma.contratos_cv_assinaturas.findFirst({ where: { contrato_id: contratoId, status: { in: ["enviado", "assinado", "cancelado"] } }, orderBy: { criado_em: "desc" } });
  const rep = await prisma.parceiros.findUnique({ where: { id: REPRESENTANTE_DA_IMOBILIARIA }, select: { nome: true, telefone: true, email: true, cpf: true, data_nascimento: true } });
  const paraAssinar = (p: { nome: string; telefone: string | null; email: string | null; cpf: string | null }, nascimento: Date | null, papel: string, role: string): SignatarioForm => ({
    nome: p.nome,
    email: p.email ?? "",
    cpf: p.cpf ?? "",
    telefone: p.telefone ?? "",
    nascimento: nascimento ? nascimento.toISOString().slice(0, 10) : "",
    papel,
    role,
    canal: p.email?.includes("@") ? "email" : "whatsapp"
  });
  // na locação com administração a JV assina pelo locador: ele e os corretores aparecem desmarcados
  const daTransacao = (partes?.pessoas ?? []).map((p) => ({
    ...paraAssinar(p, p.nascimento, p.papel, p.tipo === "corretor" ? "broker" : p.papel === m.dono ? m.roleDono : m.roleOutro),
    opcional: m.jvAssinaPeloDono && (p.tipo === "corretor" || p.papel === m.dono)
  }));
  const obrigatorios = daTransacao.filter((s) => !s.opcional);
  const comJV = rep ? incluirImobiliaria(obrigatorios, paraAssinar({ ...rep, nome: NOME_DA_IMOBILIARIA }, rep.data_nascimento, m.papelJV, m.roleJV)) : obrigatorios;
  const jaEntrou = new Set(comJV.map((s) => s.email.trim().toLowerCase()).filter(Boolean));
  return {
    configurado: clicksignConfigurado(),
    teste: clicksignDeTeste(),
    sugeridos: [...comJV, ...daTransacao.filter((s) => s.opcional && !jaEntrou.has(s.email.trim().toLowerCase()))],
    pendente: [],
    envio: a
      ? { status: a.status, versao: a.versao_numero, em: a.criado_em.toISOString(), por: a.criado_por_nome, aviso: a.aviso, temPdf: !!a.pdf_assinado_caminho, signatarios: a.signatarios as unknown as Signatario[] }
      : null
  };
}

// Tudo que a tela do bloco "Contrato" precisa.
export async function carregarContrato(transacaoId: string, modelo: ModeloContrato): Promise<ContratoTela> {
  const m = MODELOS_CONTRATO[modelo];
  const [conferencia, c, partes, antigos] = await Promise.all([
    conferirContrato(modelo, transacaoId),
    prisma.contratos_cv.findUnique({ where: { transacao_id: transacaoId } }),
    participantes(transacaoId, modelo),
    prisma.documentos_gerados.findMany({ where: { entidade_tipo: "transacao", entidade_id: transacaoId, tipo_documento: m.tipoDocumento, status: "Sucesso", NOT: { arquivo_caminho: { startsWith: "contratos-cv/" } } }, orderBy: { gerado_em: "desc" }, select: { id: true, gerado_em: true } })
  ]);
  const destinatarios = (partes?.pessoas ?? []).map((p) => ({ tipo: p.tipo, id: p.id, nome: p.nome, papel: p.papel, whatsapp: !!numeroWhatsapp((p.telefone ?? "").replace(/\D/g, "")), email: !!p.email?.includes("@") }));
  const base: ContratoTela = { modelo, assinatura: null, contrato: null, conferencia, versoes: [], eventos: [], cadeia: null, cadastro: null, destinatarios, antigos: antigos.map((a) => ({ id: a.id, em: a.gerado_em.toISOString() })) };
  if (!c) return base;

  const [versoes, eventos, cadeia] = await Promise.all([
    prisma.contratos_cv_versoes.findMany({ where: { contrato_id: c.id }, orderBy: { numero: "desc" }, select: { id: true, numero: true, tipo: true, origem: true, criado_por_nome: true, criado_em: true, codigo: true, arquivo_caminho: true, texto: true, dados: true } }),
    prisma.contratos_cv_eventos.findMany({ where: { contrato_id: c.id }, orderBy: { seq: "desc" }, take: 60 }),
    verificarCadeia(c.id)
  ]);
  const nomes = await nomesDe([c.aberto_por]);
  const ultima = versoes[0];

  // O cadastro mudou desde a última versão? O quê, quem mexeu e quando.
  let cadastro: ContratoTela["cadastro"] = null;
  if (ultima) {
    let mudancas: Mudanca[] = [];
    let erroDados: string | null = null;
    try {
      mudancas = compararDados(ultima.dados as Record<string, unknown>, await montarDadosContrato(m.tipoDocumento, transacaoId), m.rotuloValor);
    } catch (e) {
      erroDados = e instanceof Error ? e.message : String(e);
    }
    let edicoes: EdicaoCadastro[] = [];
    if (partes) {
      const ids = [transacaoId, ...(partes.t.imovel_id ? [partes.t.imovel_id] : []), ...partes.pessoas.filter((p) => p.tipo === "cliente").map((p) => p.id)];
      const logs = await prisma.logs_alteracao.findMany({
        where: { entidade_id: { in: ids }, criado_em: { gt: ultima.criado_em }, NOT: { acao: { startsWith: "contrato_cv_" } } },
        orderBy: { criado_em: "desc" },
        take: 20,
        select: { criado_em: true, parceiro_id: true, entidade_tipo: true, acao: true, dados_antes: true, dados_depois: true }
      });
      const quem = await nomesDe(logs.map((l) => l.parceiro_id));
      const rot: Record<string, string> = { transacoes: "transação", clientes: "cadastro de cliente", imoveis: "cadastro do imóvel" };
      edicoes = logs.map((l) => ({
        quando: l.criado_em.toISOString(),
        quem: l.parceiro_id ? (quem.get(l.parceiro_id) ?? null) : null,
        o_que: `${l.acao.replace(/_/g, " ")} (${rot[l.entidade_tipo] ?? l.entidade_tipo})`,
        detalhes: mudancasDoLog(l.entidade_tipo, l.dados_antes, l.dados_depois, m.rotuloValor)
      }));
    }
    cadastro = { mudancas, erroDados, edicoes };
  }

  return {
    ...base,
    assinatura:
      m.clicksign
        ? { ...(await assinaturaDaTela(c.id, partes, m)), pendente: c.status === "definitivo" ? await cadastroPendente({ ...c, transacao_id: transacaoId }).catch(() => ["não consegui conferir o cadastro"]) : [] }
        : null,
    contrato: {
      id: c.id,
      status: c.status,
      versaoAtual: c.versao_atual,
      abertoEm: c.aberto_em.toISOString(),
      abertoPor: c.aberto_por ? (nomes.get(c.aberto_por) ?? null) : null,
      definitivoEm: c.definitivo_em?.toISOString() ?? null,
      assinadoEm: c.assinado_em ? c.assinado_em.toISOString().slice(0, 10) : null,
      assinadoObs: c.assinado_obs
    },
    versoes: await Promise.all(versoes.map(async (v, k) => {
      const anterior = versoes[k + 1];
      // versões feitas antes de guardar o texto: lê do arquivo, só quando precisa comparar
      const meu = v.texto ? textoDe(v.texto) : anterior ? await textoDoArquivo(v.arquivo_caminho) : null;
      const dele = anterior ? (anterior.texto ? textoDe(anterior.texto) : await textoDoArquivo(anterior.arquivo_caminho)) : null;
      return {
        id: v.id,
        numero: v.numero,
        tipo: v.tipo,
        origem: v.origem,
        por: v.criado_por_nome,
        em: v.criado_em.toISOString(),
        codigo: v.codigo,
        temPdf: true,
        alteracoes: meu && dele ? compararTextos(dele, meu).slice(0, 60) : null,
        lugares: meu && dele ? [...clausulasMudadas(dele, meu), ...itensMudados(dele, meu)].slice(0, 30) : []
      };
    })),
    eventos: eventos.map((e) => ({ seq: e.seq, tipo: e.tipo, quem: e.ator_nome, ts: e.ts, detalhe: e.detalhe as Record<string, unknown>, hash: e.hash })),
    cadeia,
    cadastro
  };
}

// ---------------------------------------------------------------------------------------------------------
// Operações
// ---------------------------------------------------------------------------------------------------------
async function comPin(ator: Ator, pin: string): Promise<Resp> {
  const r = await verificarPin(ator.parceiroId, pin);
  return r.ok ? { ok: true } : { ok: false, erro: r.erro };
}

// só os contratos de transação: os de gestão têm operações próprias (lib/gestoes/documento.ts)
const doProcesso = async (contratoId: string) => {
  const c = await prisma.contratos_cv.findUnique({ where: { id: contratoId } });
  return c?.transacao_id ? { ...c, transacao_id: c.transacao_id } : null;
};
const modeloDe = (c: { modelo: string }): ModeloContrato => (Object.hasOwn(MODELOS_CONTRATO, c.modelo) ? (c.modelo as ModeloContrato) : "compra_venda");

export async function abrirContrato(ator: Ator, transacaoId: string, pin: string): Promise<Resp<{ id: string }>> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const t = await prisma.transacoes.findUnique({ where: { id: transacaoId }, select: { tipo: true, eh_administracao: true, status: true, adm_imovel_id: true, excluido: true, id_legado: true } });
  const modelo = t && !t.excluido ? modeloDaTransacao(t) : null;
  if (!t || !modelo) return { ok: false, erro: "Esta transação não usa o contrato controlado." };
  if (await prisma.contratos_cv.findUnique({ where: { transacao_id: transacaoId }, select: { id: true } })) return { ok: false, erro: "Este contrato já foi iniciado. Atualize a página." };
  const c = await prisma.$transaction(async (tx) => {
    const novo = await tx.contratos_cv.create({ data: { transacao_id: transacaoId, modelo, aberto_por: ator.parceiroId } });
    await novoEvento(tx, novo.id, ator, "aberto", { transacao: t.id_legado });
    return novo;
  });
  return { ok: true, id: c.id };
}

async function pdfDe(docx: Buffer, rodape: string): Promise<Buffer> {
  try {
    const conv = await converterSeConfigurado(docx);
    if (conv.extensao === "pdf") return conv.buffer;
  } catch {
    // conversor fora do ar: usa o PDF feito pelo próprio sistema
  }
  return docxParaPdf(docx, rodape);
}

// PDF de uma versão. Versões criadas antes de existir PDF ganham o arquivo na hora (a partir do .docx guardado).
async function garantirPdf(contratoId: string, transacaoId: string, v: { numero: number; tipo: string; arquivo_caminho: string; pdf_caminho: string | null }): Promise<string | null> {
  if (v.pdf_caminho) return v.pdf_caminho;
  const caminho = `contratos-cv/${contratoId}/v${v.numero}-${v.tipo}.pdf`;
  if (await baixarDocumentoGerado(caminho)) return caminho;
  const docx = await baixarDocumentoGerado(v.arquivo_caminho);
  if (!docx) return null;
  const t = await prisma.transacoes.findUnique({ where: { id: transacaoId }, select: { id_legado: true } });
  await subirDocumentoGerado(caminho, await pdfDe(docx, `Identificador ${t?.id_legado ?? transacaoId}`), "application/pdf");
  return caminho;
}

type Publicacao = {
  contrato: { id: string; transacao_id: string | null; gestao_id?: string | null; parceiro_id?: string | null; adm_imovel_id?: string | null; versao_atual: number; modelo: string };
  // documento de gestão: como ele é chamado na linha de verificação e onde aparece nos documentos gerados
  gestao?: { id: string; rotulo: string; tipoDocumento: string };
  // contrato de associação: o documento pertence ao parceiro
  parceiro?: { id: string; rotulo: string; tipoDocumento: string };
  // contrato de administração: o documento pertence à administração
  administracao?: { id: string; rotulo: string; tipoDocumento: string };
  tipo: "minuta" | "definitivo";
  origem: "cadastro" | "edicao" | "definitivo";
  docxBase: Buffer;
  dados: Record<string, unknown>;
  hashDados: string;
  evento: Record<string, unknown>;
};

// Cria a versão: refaz faixa de minuta e linha de verificação, gera o PDF, guarda os arquivos e registra tudo
// (versão + evento) numa única transação do banco.
export async function publicar(ator: Ator, pub: Publicacao): Promise<Resp<{ numero: number }>> {
  const t = pub.contrato.transacao_id ? await prisma.transacoes.findUnique({ where: { id: pub.contrato.transacao_id }, select: { id_legado: true } }) : null;
  const identificador = t?.id_legado ?? pub.contrato.transacao_id ?? pub.gestao?.id ?? pub.administracao?.id ?? pub.parceiro!.id;
  const numero = pub.contrato.versao_atual + 1;
  const textoFinal = paragrafosEditaveis(pub.docxBase).map((p) => p.texto);
  const codigo = codigoDoTexto(textoFinal);
  let docx: Buffer;
  let pdf: Buffer;
  try {
    const verificacao = `SisEng · ${pub.gestao?.rotulo ?? pub.administracao?.rotulo ?? pub.parceiro?.rotulo ?? "Contrato"} ${identificador} · ${pub.tipo === "minuta" ? "minuta" : "versão definitiva"} ${numero} · código de verificação ${codigo}`;
    docx = retocarContrato(pub.docxBase, { faixa: pub.tipo === "minuta" ? `MINUTA — VERSÃO ${numero} — NÃO VÁLIDA PARA ASSINATURA` : undefined, verificacao });
    pdf = await pdfDe(docx, verificacao);
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não consegui gerar o documento." };
  }
  const caminhoDocx = `contratos-cv/${pub.contrato.id}/v${numero}-${pub.tipo}.docx`;
  const caminhoPdf = `contratos-cv/${pub.contrato.id}/v${numero}-${pub.tipo}.pdf`;
  await subirDocumentoGerado(caminhoDocx, docx, MIME_DOCX);
  await subirDocumentoGerado(caminhoPdf, pdf, "application/pdf");
  const shaDocx = sha256(docx);
  const shaPdf = sha256(pdf);
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv_versoes.create({
      data: {
        contrato_id: pub.contrato.id,
        numero,
        tipo: pub.tipo,
        origem: pub.origem,
        criado_por: ator.parceiroId,
        criado_por_nome: ator.nome,
        dados: pub.dados as object,
        ajustes: { clausulas: [] },
        hash_dados: pub.hashDados,
        arquivo_caminho: caminhoDocx,
        arquivo_sha256: shaDocx,
        extensao: "docx",
        texto: textoFinal,
        pdf_caminho: caminhoPdf,
        pdf_sha256: shaPdf,
        codigo
      }
    });
    await tx.contratos_cv.update({
      where: { id: pub.contrato.id },
      data: { versao_atual: numero, updated_at: new Date(), ...(pub.tipo === "definitivo" ? { status: "definitivo", definitivo_em: new Date(), definitivo_por: ator.parceiroId } : {}) }
    });
    await novoEvento(tx, pub.contrato.id, ator, pub.tipo === "definitivo" ? "definitivo_gerado" : pub.origem === "edicao" ? "minuta_editada" : "minuta_gerada", {
      versao: numero,
      codigo,
      hash_texto: sha256(jsonCanonico(textoFinal)),
      arquivo_sha256: shaDocx,
      pdf_sha256: shaPdf,
      ...pub.evento
    });
  });
  if (pub.tipo === "definitivo") {
    // também aparece na lista de documentos gerados da transação, como os contratos de antes
    const onde = pub.administracao
      ? { entidade_tipo: "adm_imovel", entidade_id: pub.contrato.adm_imovel_id!, tipo_documento: pub.administracao.tipoDocumento }
      : pub.parceiro
      ? { entidade_tipo: "parceiro", entidade_id: pub.contrato.parceiro_id!, tipo_documento: pub.parceiro.tipoDocumento }
      : pub.gestao
      ? { entidade_tipo: "gestao", entidade_id: pub.contrato.gestao_id!, tipo_documento: pub.gestao.tipoDocumento }
      : { entidade_tipo: "transacao", entidade_id: pub.contrato.transacao_id!, tipo_documento: MODELOS_CONTRATO[modeloDe(pub.contrato)].tipoDocumento };
    await prisma.documentos_gerados.create({ data: { ...onde, arquivo_caminho: caminhoPdf, status: "Sucesso" } }).catch(() => undefined);
  }
  return { ok: true, numero };
}

export async function ultimaVersao(contratoId: string) {
  return prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: contratoId }, orderBy: { numero: "desc" } });
}

// Gera (ou refaz) a minuta a partir do cadastro. Refazer descarta o texto editado à mão — por isso só é aceito se o
// cadastro mudou, e a tela avisa antes.
export async function gerarMinutaDoCadastro(ator: Ator, contratoId: string, pin: string): Promise<Resp<{ numero: number }>> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const c = await doProcesso(contratoId);
  if (!c) return { ok: false, erro: "Contrato não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O contrato não está em edição." };
  const m = MODELOS_CONTRATO[modeloDe(c)];
  const conf = await conferirContrato(modeloDe(c), c.transacao_id);
  if (conf.erros > 0) return { ok: false, erro: `Corrija antes de gerar: ${conf.itens.filter((i) => i.nivel === "erro").map((i) => i.texto).join(" ")}` };
  const anterior = await ultimaVersao(c.id);
  let dados: Record<string, unknown>;
  let base: Buffer;
  try {
    dados = await montarDadosContrato(m.tipoDocumento, c.transacao_id);
    base = await preencherContrato(m.tipoDocumento, dados);
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não consegui montar o contrato." };
  }
  if (anterior && jsonCanonico(anterior.dados) === jsonCanonico(dados)) return { ok: false, erro: `O cadastro não mudou desde a versão ${anterior.numero}. Para ajustar o texto, use “Editar texto”.` };
  const campos = compararDados((anterior?.dados as Record<string, unknown> | undefined) ?? null, dados, m.rotuloValor).map((x) => x.campo);
  return publicar(ator, {
    contrato: c,
    tipo: "minuta",
    origem: "cadastro",
    docxBase: base,
    dados,
    hashDados: sha256(jsonCanonico(dados)),
    evento: { origem: "cadastro", ...(anterior ? { campos_alterados: campos, descartou_edicoes: anterior.origem === "edicao" } : {}) }
  });
}

// Texto de uma versão, para o editor (parágrafo por parágrafo).
export async function lerTexto(contratoId: string, versaoId: string): Promise<Resp<{ numero: number; paragrafos: { texto: string; fixo: boolean }[] }>> {
  const v = await prisma.contratos_cv_versoes.findFirst({ where: { id: versaoId, contrato_id: contratoId }, select: { numero: true, arquivo_caminho: true } });
  if (!v) return { ok: false, erro: "Versão não encontrada." };
  const arquivo = await baixarDocumentoGerado(v.arquivo_caminho);
  if (!arquivo) return { ok: false, erro: "Não consegui abrir o arquivo desta versão agora." };
  return { ok: true, numero: v.numero, paragrafos: paragrafosEditaveis(arquivo) };
}

// Salva o texto editado como uma nova minuta (a anterior continua guardada). Só a versão mais recente pode ser editada.
export async function salvarEdicao(ator: Ator, contratoId: string, baseNumero: number, itens: ItemEditado[], pin: string): Promise<Resp<{ numero: number; alterados: number; incluidos: number; removidos: number; movidos: number }>> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const c = await doProcesso(contratoId);
  if (!c) return { ok: false, erro: "Contrato não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O contrato não está em edição. Reabra para editar." };
  if (c.versao_atual !== baseNumero) return { ok: false, erro: "Outra pessoa gerou uma versão nova enquanto você editava. Feche o editor e abra de novo." };
  const base = await ultimaVersao(c.id);
  if (!base) return { ok: false, erro: "Gere a minuta antes de editar." };
  const arquivo = await baixarDocumentoGerado(base.arquivo_caminho);
  if (!arquivo) return { ok: false, erro: "Não consegui abrir o arquivo da versão atual." };
  let r;
  try {
    r = aplicarEdicao(arquivo, itens);
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não consegui aplicar a edição." };
  }
  if (r.resumo.alterados + r.resumo.incluidos + r.resumo.removidos + r.resumo.movidos === 0) return { ok: false, erro: "Nada mudou no texto." };
  const textoAntes = paragrafosEditaveis(arquivo).map((p) => p.texto);
  const lugares = [...clausulasMudadas(textoAntes, r.texto), ...itensMudados(textoAntes, r.texto)].slice(0, 30);
  const pub = await publicar(ator, {
    contrato: c,
    tipo: "minuta",
    origem: "edicao",
    docxBase: r.docx,
    dados: base.dados as Record<string, unknown>,
    hashDados: base.hash_dados,
    evento: { origem: "edicao", base: base.numero, alterados: r.resumo.alterados, incluidos: r.resumo.incluidos, removidos: r.resumo.removidos, movidos: r.resumo.movidos, lugares }
  });
  return pub.ok ? { ...pub, ...r.resumo } : pub;
}

export async function gerarDefinitivo(ator: Ator, contratoId: string, pin: string): Promise<Resp<{ numero: number }>> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const c = await doProcesso(contratoId);
  if (!c) return { ok: false, erro: "Contrato não encontrado." };
  if (c.status !== "em_edicao") return { ok: false, erro: "O contrato não está em edição." };
  const ultima = await ultimaVersao(c.id);
  if (!ultima || !(await prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: c.id, tipo: "minuta" }, select: { id: true } }))) return { ok: false, erro: "Gere e revise ao menos uma minuta antes do contrato definitivo." };
  const conf = await conferirContrato(modeloDe(c), c.transacao_id);
  if (conf.erros > 0) return { ok: false, erro: `Corrija antes de gerar: ${conf.itens.filter((i) => i.nivel === "erro").map((i) => i.texto).join(" ")}` };
  const arquivo = await baixarDocumentoGerado(ultima.arquivo_caminho);
  if (!arquivo) return { ok: false, erro: "Não consegui abrir o arquivo da versão atual." };
  const cadastro = await montarDadosContrato(MODELOS_CONTRATO[modeloDe(c)].tipoDocumento, c.transacao_id).catch(() => null);
  return publicar(ator, { contrato: c, tipo: "definitivo", origem: "definitivo", docxBase: arquivo, dados: ultima.dados as Record<string, unknown>, hashDados: ultima.hash_dados, evento: { origem: "definitivo", base: ultima.numero, ...(cadastro ? { hash_cadastro: sha256(jsonCanonico(cadastro)) } : {}) } });
}

// Link curto para a equipe abrir uma versão em Word ou PDF — a abertura fica registrada.
export async function abrirVersao(ator: Ator, contratoId: string, versaoId: string, formato: "docx" | "pdf"): Promise<Resp<{ url: string }>> {
  const v = await prisma.contratos_cv_versoes.findFirst({ where: { id: versaoId, contrato_id: contratoId }, select: { numero: true, tipo: true, arquivo_caminho: true, pdf_caminho: true } });
  if (!v) return { ok: false, erro: "Versão não encontrada." };
  const contrato = await doProcesso(contratoId);
  const caminho = formato === "pdf" ? await garantirPdf(contratoId, contrato?.transacao_id ?? "", v) : v.arquivo_caminho;
  if (!caminho) return { ok: false, erro: "Não consegui preparar o PDF desta versão." };
  const url = await criarUrlAssinadaDocumentoGerado(caminho, VALIDADE_ABRIR_SEG);
  if (!url) return { ok: false, erro: "Não consegui abrir o arquivo agora." };
  await novoEvento(prisma, contratoId, ator, "versao_aberta", { versao: v.numero, formato });
  return { ok: true, url };
}

export type DadosEnvio = { whatsappUrl: string | null; mensagem: string; email?: boolean };

// Envio da versão mais recente (sempre em PDF) a um cliente ou corretor da transação, por WhatsApp (devolve o link
// pronto) ou e-mail.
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
  const v = await prisma.contratos_cv_versoes.findFirst({ where: { id: d.versaoId, contrato_id: c.id }, select: { id: true, numero: true, tipo: true, arquivo_caminho: true, pdf_caminho: true } });
  if (!v) return { ok: false, erro: "Versão não encontrada." };
  if (v.numero !== c.versao_atual) return { ok: false, erro: "Só a versão mais recente pode ser enviada. Atualize a página." };
  const caminhoPdf = await garantirPdf(c.id, c.transacao_id, v);
  if (!caminhoPdf) return { ok: false, erro: "Não consegui preparar o PDF desta versão." };

  const m = MODELOS_CONTRATO[modeloDe(c)];
  const partes = await participantes(c.transacao_id, modeloDe(c));
  const destino = partes?.pessoas.find((x) => x.tipo === d.tipo && x.id === d.id);
  if (!partes || !destino) return { ok: false, erro: "Esse destinatário não faz parte desta transação." };

  const numero = d.canal === "whatsapp" ? numeroWhatsapp((destino.telefone ?? "").replace(/\D/g, "")) : null;
  if (d.canal === "whatsapp" && !numero) return { ok: false, erro: `${destino.nome} não tem telefone válido cadastrado.` };
  if (d.canal === "email" && !destino.email?.includes("@")) return { ok: false, erro: `${destino.nome} não tem e-mail cadastrado.` };

  const url = await criarLinkContrato({ contratoId: c.id, versao: v.numero, caminho: caminhoPdf, criadoPor: ator.parceiroId, segundos: VALIDADE_ENVIO_SEG }).catch(() => null);
  if (!url) return { ok: false, erro: "Não consegui gerar o link do documento agora." };
  const primeiro = destino.nome.split(" ")[0];
  const quem = ator.nome.split(" ")[0];
  const endereco = partes.t.imoveis?.endereco ?? "o imóvel";
  const oque = v.tipo === "minuta" ? `a *minuta* do contrato de ${m.nome} (versão ${v.numero}, em PDF)` : `o *contrato de ${m.nome}* para assinatura (em PDF)`;
  const mensagem = `Olá, ${primeiro}! Aqui é ${quem}, da RE/MAX Engimob. Segue ${oque} do imóvel ${endereco}. Link para ler (vale por 72 horas): ${url}${v.tipo === "minuta" ? "\n\nÉ uma minuta, ainda sujeita a ajustes. Qualquer ponto que queira alterar, é só me avisar." : ""}`;

  if (d.canal === "whatsapp") {
    await novoEvento(prisma, c.id, ator, "versao_enviada", { versao: v.numero, canal: "whatsapp", formato: "pdf", para: destino.nome, papel: destino.papel });
    return { ok: true, whatsappUrl: `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`, mensagem };
  }

  const html = `<div style="font-family: sans-serif; font-size: 14px; color: #1f2937; max-width: 560px;">
    <p>Olá, ${primeiro}!</p>
    <p>Segue ${v.tipo === "minuta" ? `a <strong>minuta</strong> do contrato de ${m.nome} (versão ${v.numero}, em PDF)` : `o <strong>contrato de ${m.nome}</strong> para assinatura (em PDF)`} do imóvel ${endereco}.</p>
    <p><a href="${url}" style="display:inline-block;background:#1d1d6b;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Abrir o PDF</a></p>
    <p style="color:#6b7280;font-size:12px;">O link vale por 72 horas. ${v.tipo === "minuta" ? "É uma minuta, ainda sujeita a ajustes. " : ""}Enviado por ${ator.nome} — RE/MAX Engimob.</p></div>`;
  const r = await enviarEmail({ to: destino.email!, subject: `${v.tipo === "minuta" ? "Minuta" : "Contrato"} de ${m.nome} — ${endereco}`, html });
  await novoEvento(prisma, c.id, ator, r.ok ? "versao_enviada" : "envio_falhou", { versao: v.numero, canal: "email", formato: "pdf", para: destino.nome, papel: destino.papel });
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
  if (c?.status === "em_assinatura") return { ok: false, erro: "Cancele primeiro o envio para assinatura." };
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
    await registrarNaTransacao(tx, c.transacao_id!, ator, { evento: "assinado", data: dataAssinatura });
  });
  return { ok: true };
}
