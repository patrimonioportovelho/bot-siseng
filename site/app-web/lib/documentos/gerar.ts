import fs from "node:fs/promises";
import path from "node:path";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { prisma } from "@/lib/prisma";
import { supabaseAdmin, subirDocumentoGerado, criarUrlAssinadaDocumentoGerado } from "@/lib/supabase-admin";
import type { TipoDocumento } from "./campos";
import { valorPorExtenso, dataPorExtenso, dataPorExtensoComZero, formatarCpf } from "./extenso";
import { formatTelefone, formatInscricao, formatCnpj, hojeComoDataCalendario, somarMeses, valorEditavelParaDecimal } from "@/lib/format";
import { ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL } from "@/lib/clientes/opcoes";
import { UF_PARA_ESTADO } from "@/lib/enderecos";
import { CAMPOS_FICHA, ESCOLHAS_FICHA, GRUPOS_FICHA, fichaDoJson, marcarOpcoes } from "@/lib/gestoes/ficha";

// Nome do arquivo .docx (com o timbrado já formatado) que corresponde a cada
// tipo de documento. Os arquivos ficam em site/app-web/templates/ — ver
// templates/README.md para como criar/editar cada um.
const ARQUIVO_TEMPLATE: Record<TipoDocumento, string> = {
  contrato_locacao: "contrato_locacao.docx",
  contrato_locacao_sem_administracao: "contrato_locacao_sem_administracao.docx",
  contrato_compra_venda: "contrato_compra_venda.docx",
  carta_preferencia: "carta_preferencia.docx",
  contrato_administracao: "contrato_administracao.docx",
  contrato_associacao_corretor: "contrato_associacao_corretor.docx",
  contrato_associacao_corretor_estagiario: "contrato_associacao_corretor_estagiario.docx",
  termo_entrega_chaves: "termo_entrega_chaves.docx",
  recibo_honorarios: "recibo_honorarios.docx",
  repasse_administracao: "repasse_administracao.docx",
  repasse_primeira_locacao: "repasse_primeira_locacao.docx",
  contrato_gestao: "contrato_gestao.docx",
  ficha_captacao: "ficha_captacao.docx",
  proposta_compra_venda: "PROPOSTA DE COMPRA E VENDA.docx"
};

// URL do serviço de conversão docx -> PDF (Gotenberg rodando no Railway).
// Ex.: DOCUMENT_CONVERTER_URL=https://gotenberg-production.up.railway.app
// Se não estiver configurado, o motor devolve o .docx preenchido sem converter,
// para não travar o desenvolvimento local antes de o serviço existir.
const DOCUMENT_CONVERTER_URL = process.env.DOCUMENT_CONVERTER_URL;

export type GerarDocumentoParams = {
  tipoDocumento: TipoDocumento;
  entidadeTipo:
    | "transacao"
    | "adm_imovel"
    | "cont_corretor"
    | "cont_corretor_estagiario"
    | "parceiro"
    | "chaves"
    | "movimentacao"
    | "gestao"
    | "proposta";
  entidadeId: string;
  usuarioId?: string;
};

// Qual entidadeTipo cada modelo de documento espera (usado pela tela de
// geração em Configurações para saber que tipo de registro buscar).
// cont_corretor e cont_corretor_estagiario são dois modelos distintos: cada
// um busca só parceiros com a função correspondente (ver buscarRegistrosAction
// em lib/documentos/actions.ts).
export const ENTIDADE_POR_DOCUMENTO: Record<TipoDocumento, GerarDocumentoParams["entidadeTipo"]> = {
  contrato_locacao: "transacao",
  contrato_locacao_sem_administracao: "transacao",
  contrato_compra_venda: "transacao",
  carta_preferencia: "gestao",
  contrato_administracao: "adm_imovel",
  contrato_associacao_corretor: "cont_corretor",
  contrato_associacao_corretor_estagiario: "cont_corretor_estagiario",
  termo_entrega_chaves: "chaves",
  recibo_honorarios: "movimentacao",
  repasse_administracao: "movimentacao",
  repasse_primeira_locacao: "movimentacao",
  contrato_gestao: "gestao",
  ficha_captacao: "gestao",
  proposta_compra_venda: "proposta"
};

export async function gerarDocumento(params: GerarDocumentoParams): Promise<string> {
  // Estes contratos têm fluxo próprio (PIN, versões, histórico de quem editou): não saem pelo gerador avulso.
  if (params.tipoDocumento === "contrato_compra_venda" || params.tipoDocumento === "contrato_locacao_sem_administracao") {
    throw new Error("Este contrato é gerado na própria transação (bloco “Contrato”), com PIN e histórico de quem editou.");
  }
  if (params.tipoDocumento === "contrato_administracao") {
    throw new Error("O contrato de administração é gerado dentro da própria administração (aba “Contrato”).");
  }
  const { tipoDocumento, entidadeTipo, entidadeId, usuarioId } = params;

  try {
    const dados = await montarDadosDoMerge(tipoDocumento, entidadeId);
    const docxBuffer = await preencherTemplate(ARQUIVO_TEMPLATE[tipoDocumento], dados);
    const arquivoFinal = DOCUMENT_CONVERTER_URL
      ? await converterParaPdf(docxBuffer)
      : { buffer: docxBuffer, extensao: "docx" as const };

    // Achado "Crítico" da auditoria de 01/08/2026: o bucket "documentos"
    // (usado até aqui) é público — link permanente, abre sem login, e o
    // documento tem CPF/RG/endereço/dados bancários dentro. A partir de
    // agora, todo documento gerado vai pro bucket privado
    // "documentos-gerados" (ver lib/supabase-admin.ts) e é aberto por URL
    // assinada, pedida de novo a cada abertura — nunca fica um link
    // permanente exposto. Documentos já gerados antes disso continuam com
    // arquivo_url apontando pro bucket antigo, sem nenhuma mudança.
    const caminho = `${entidadeTipo}/${tipoDocumento}/${entidadeId}-${Date.now()}.${arquivoFinal.extensao}`;
    const contentType =
      arquivoFinal.extensao === "pdf"
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    await subirDocumentoGerado(caminho, arquivoFinal.buffer, contentType);

    const urlAssinada = await criarUrlAssinadaDocumentoGerado(caminho);
    if (!urlAssinada) {
      throw new Error("O documento foi salvo, mas não consegui gerar o link para abrir agora. Tente abrir de novo em instantes.");
    }

    await prisma.documentos_gerados.create({
      data: {
        entidade_tipo: entidadeTipo,
        entidade_id: entidadeId,
        tipo_documento: tipoDocumento,
        arquivo_caminho: caminho,
        gerado_por_usuario_id: usuarioId ?? null,
        status: "Sucesso"
      }
    });

    return urlAssinada;
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    await prisma.documentos_gerados.create({
      data: {
        entidade_tipo: entidadeTipo,
        entidade_id: entidadeId,
        tipo_documento: tipoDocumento,
        gerado_por_usuario_id: usuarioId ?? null,
        status: "Erro",
        mensagem
      }
    });
    throw erro;
  }
}

// Em desenvolvimento local (TEMPLATES_LOCAL_DIR configurado no .env, apontando
// para bot-siseng/templates/), lê o arquivo direto do disco. Em produção, esse
// diretório não existe no build da Vercel — busca do bucket "templates" no
// Supabase Storage, onde uma cópia de cada .docx deve ser mantida sincronizada
// (ver bot-siseng/templates/README.md).
export async function carregarTemplate(nomeArquivo: string): Promise<Buffer> {
  const pastaLocal = process.env.TEMPLATES_LOCAL_DIR;

  if (pastaLocal) {
    return fs.readFile(path.join(pastaLocal, nomeArquivo));
  }

  const supabase = supabaseAdmin();
  const { data, error } = await supabase.storage.from("templates").download(nomeArquivo);
  if (error || !data) {
    throw new Error(
      `Não consegui baixar o template "${nomeArquivo}" do bucket "templates" no Supabase Storage: ` +
        (error?.message ?? "arquivo não encontrado")
    );
  }
  return Buffer.from(await data.arrayBuffer());
}

async function preencherTemplate(
  nomeArquivo: string,
  dados: Record<string, unknown>
): Promise<Buffer> {
  const conteudoTemplate = await carregarTemplate(nomeArquivo);
  const zip = new PizZip(conteudoTemplate);
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: "{{", end: "}}" }
  });
  doc.render(dados);
  return doc.getZip().generate({ type: "nodebuffer" });
}

// Timeout de 30s — achado "menor" da auditoria de 29/08/2026: sem isso, se o
// Gotenberg no Railway travar ou ficar sem resposta, a geração de documento
// ficava pendurada até o timeout da própria Vercel (bem mais longo e sem
// mensagem clara pro usuário). Com o timeout aqui, cai no catch de
// gerarDocumento() e mostra um erro entendível.
async function converterParaPdf(docxBuffer: Buffer): Promise<{ buffer: Buffer; extensao: "pdf" }> {
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(docxBuffer)]), "documento.docx");
  let resposta: Response;
  try {
    resposta = await fetch(`${DOCUMENT_CONVERTER_URL}/forms/libreoffice/convert`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30_000)
    });
  } catch (erro) {
    if (erro instanceof Error && erro.name === "TimeoutError") {
      throw new Error("O conversor de PDF demorou demais para responder. Tente novamente em instantes.");
    }
    throw erro;
  }
  if (!resposta.ok) {
    throw new Error(`Falha ao converter para PDF (status ${resposta.status})`);
  }
  const buffer = Buffer.from(await resposta.arrayBuffer());
  return { buffer, extensao: "pdf" };
}

// Formata um valor decimal como número brasileiro simples (sem "R$"), do
// jeito que costuma aparecer dentro do corpo de um contrato: "1.850,00".
function numero(valor: unknown): string {
  const n = Number(valor ?? 0);
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function percentual(valor: unknown): string {
  const n = Number(valor ?? 0) * 100;
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

// d aqui é sempre coluna @db.Date (data_assinatura, data_vencimento,
// data_pagamento, data_nascimento, vencimento, chaves.data...) — não tem
// horário/fuso próprio, é só um dia do calendário gravado como meia-noite
// UTC. timeZone "UTC" (não "America/Porto_Velho") evita empurrar essa
// meia-noite pro dia anterior — era isso que fazia a Data de Assinatura do
// contrato de Locação/Compra e Venda sair um dia antes do que foi digitado.
function dataCurta(d: Date | null | undefined): string {
  return d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "";
}

// Término de contrato = data de início + prazo em meses (mesma regra de
// somarMeses usada no formulário). Devolve dia de calendário (UTC) ou null.
function terminoPeloPrazo(inicio: Date, prazoMeses: number | null | undefined): Date | null {
  if (!prazoMeses) return null;
  const iso = somarMeses(new Date(inicio).toISOString().slice(0, 10), prazoMeses);
  return iso ? new Date(`${iso}T00:00:00Z`) : null;
}

function mesReferencia(d: Date | null | undefined): string {
  if (!d) return "";
  return new Date(d).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
}

// Busca os dados da entidade e monta o objeto plano de placeholders (ver
// lib/documentos/campos.ts) que o Docxtemplater usa para preencher o .docx.
async function montarDadosDoMerge(
  tipoDocumento: TipoDocumento,
  entidadeId: string
): Promise<Record<string, unknown>> {
  switch (tipoDocumento) {
    case "contrato_locacao":
    case "contrato_locacao_sem_administracao":
    case "contrato_compra_venda":
      return montarDadosTransacao(tipoDocumento, entidadeId);
    case "carta_preferencia":
      return montarDadosGestao(entidadeId);
    case "contrato_administracao":
      return montarDadosAdmImovel(entidadeId);
    case "contrato_associacao_corretor":
    case "contrato_associacao_corretor_estagiario":
      return montarDadosContratoCorretor(entidadeId);
    case "termo_entrega_chaves":
      return montarDadosChaves(entidadeId);
    case "recibo_honorarios":
    case "repasse_administracao":
    case "repasse_primeira_locacao":
      return montarDadosMovimentacao(tipoDocumento, entidadeId);
    case "contrato_gestao":
      return montarDadosContratoGestao(entidadeId);
    case "ficha_captacao":
      return montarDadosFichaCaptacao(entidadeId);
    case "proposta_compra_venda":
      return montarDadosProposta(entidadeId);
  }
}

// Junta uma lista em português com "e" antes do último item — usado nos
// blocos de qualificação (ex.: "João, brasileiro, ... e Maria, brasileira, ...").
function listaComE(itens: string[]): string {
  const validos = itens.filter((i) => i.trim().length > 0);
  if (validos.length === 0) return "";
  if (validos.length === 1) return validos[0];
  return `${validos.slice(0, -1).join(", ")} e ${validos[validos.length - 1]}`;
}

function docTexto(c: { cpf: string | null; cnpj: string | null }): string {
  if (c.cpf) return formatarCpf(c.cpf);
  if (c.cnpj) return formatCnpj(c.cnpj);
  return "";
}

type ClienteComEndereco = {
  id?: string;
  nome: string;
  sexo: string | null;
  // Pessoa Física (padrão) ou Pessoa Jurídica — usado por qualificacaoTexto
  // pra decidir entre o parágrafo de qualificação de pessoa física
  // (nacionalidade/estado civil/profissão/RG/CPF) e o de pessoa jurídica
  // (razão social/CNPJ/sede). Cadastros antigos sem o campo caem pro mesmo
  // palpite por CNPJ presente que o resto do sistema já usa.
  tipo_cliente?: string | null;
  // Vínculo de cônjuge (ver comentário completo em prisma/schema.prisma,
  // campo clientes.conjuge_id) — usado por qualificacoesComConjuge pra
  // juntar duas partes cônjuges num parágrafo único de qualificação.
  conjuge_id?: string | null;
  // Adicionado pro contrato de gestão (Elaboração de Contrato de Gestão,
  // portal do corretor) — clientes antigos ficam NULL, e a qualificação
  // continua inferindo brasileiro/brasileira pelo campo "sexo" nesse caso
  // (ver nacionalidadeTexto abaixo).
  nacionalidade?: string | null;
  profissao: string | null;
  cat_profissao: string | null;
  estado_civil: string | null;
  // Só respondido (não-NULL) quando estado_civil pede a pergunta — ver
  // ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL (lib/clientes/opcoes.ts) e o comentário
  // em qualificacaoTexto abaixo.
  uniao_estavel?: boolean | null;
  cpf: string | null;
  cnpj: string | null;
  rg: string | null;
  expedicao: string | null;
  telefone: string | null;
  email: string | null;
  endereco: string | null;
  cidades: { nome: string } | null;
  estados: { nome: string } | null;
  // Só preenchido quando o cliente é Pessoa Jurídica e tem ao menos um sócio
  // cadastrado (ver components/socio-form.tsx e clientes_socios) — o sócio
  // de ordem 0 é o representante legal, citado na qualificação ("...neste
  // ato representada por seu sócio-administrador...") e é quem assina pela
  // PJ no bloco de assinaturas. Buscado à parte (buscarSociosRepresentantes)
  // e anexado manualmente ao objeto antes de chamar qualificacaoTexto.
  socio_representante?: ClienteComEndereco | null;
};

function enderecoClienteCompleto(c: ClienteComEndereco): string {
  return [c.endereco, c.cidades?.nome, c.estados?.nome].filter((p): p is string => Boolean(p)).join(" - ");
}

// Nacionalidade textual de um cliente — usa o campo cadastrado quando
// presente (Elaboração de Contrato de Gestão sempre pede esse campo);
// clientes antigos que nunca passaram por lá ficam com nacionalidade NULL,
// então cai pro mesmo palpite por sexo que o sistema já fazia antes de o
// campo existir.
function nacionalidadeTexto(c: { nacionalidade?: string | null; sexo: string | null }): string {
  return c.nacionalidade ?? (c.sexo === "Mulher" ? "brasileira" : "brasileiro");
}

// Endereço no formato pedido especificamente para o parágrafo de
// qualificação (ex.: "Rua Angelica, 114, casa 79, Bairro Velho, Porto Velho
// /Rondônia") — cidade e estado juntos com "/" em vez do " - " usado no
// resto do sistema (EnderecoCompleto de Gestão/Proposta continua com o
// separador antigo, só a qualificação do contrato de Compra e Venda/Locação
// usa este formato).
function enderecoQualificacaoTexto(c: ClienteComEndereco): string {
  const cidade = c.cidades?.nome ?? null;
  const estado = c.estados?.nome ?? null;
  const localidade = cidade && estado ? `${cidade} /${estado}` : cidade ?? estado;
  return [c.endereco, localidade].filter((p): p is string => Boolean(p)).join(", ");
}

// Pessoa Jurídica ou Pessoa Física — mesmo critério usado no resto do
// sistema (tipo_cliente explícito quando presente, senão infere pelo CNPJ
// cadastrado, pra cadastros antigos sem o campo).
function ehPessoaJuridica(c: { tipo_cliente?: string | null; cnpj: string | null }): boolean {
  return c.tipo_cliente === "Pessoa Jurídica" || (!c.tipo_cliente && Boolean(c.cnpj));
}

// Parágrafo de qualificação completo de uma parte (vendedor/comprador,
// locador/locatário): "Nome, nacionalidade, estado civil, profissão,
// portador(a) da carteira de identidade RG nº ... e inscrito(a) sob CPF nº
// ..., portador(a) do telefone para contato ... e e-mail eletrônico: ...,
// residente e domiciliado(a) a ...". Usado tanto sozinho (um só
// proprietário) quanto unido com "e" quando há mais de um (herdeiros etc.).
//
// Pessoa Jurídica usa um parágrafo bem diferente (razão social/CNPJ/sede,
// sem nacionalidade/estado civil/profissão/RG) e, quando o sócio
// representante legal foi buscado e anexado (socio_representante — ver
// buscarSociosRepresentantes), cita esse sócio como representante ("...neste
// ato representada por seu sócio-administrador [qualificação completa do
// sócio, pessoa física]").
//
// omitirEndereco existe só pra qualificacaoConjuntaTexto reaproveitar este
// parágrafo sem repetir "residente e domiciliado(a) a ..." quando os dois
// cônjuges moram no mesmo endereço.
function qualificacaoTexto(c: ClienteComEndereco, opcoes?: { omitirEndereco?: boolean }): string {
  const endereco = opcoes?.omitirEndereco ? "" : enderecoQualificacaoTexto(c);

  if (ehPessoaJuridica(c)) {
    const cnpjTexto = c.cnpj ? `inscrita no CNPJ sob nº ${formatCnpj(c.cnpj)}` : "";
    const telefoneTexto = c.telefone ? `telefone para contato ${formatTelefone(c.telefone)}` : "";
    const emailTexto = c.email ? `e-mail eletrônico: ${c.email}` : "";
    const contato = telefoneTexto && emailTexto ? `${telefoneTexto} e ${emailTexto}` : telefoneTexto || emailTexto;
    const representante = c.socio_representante
      ? `neste ato representada por seu sócio-administrador ${qualificacaoTexto(c.socio_representante)}`
      : "";

    const partes = [
      c.nome,
      "pessoa jurídica de direito privado",
      cnpjTexto || null,
      endereco ? `com sede em ${endereco}` : null,
      contato || null,
      representante || null
    ].filter((p): p is string => Boolean(p));
    return partes.join(", ");
  }

  const nacionalidade = nacionalidadeTexto(c);
  // Solteiro/Divorciado/Separado Judicialmente podem estar em união estável
  // sem isso aparecer no estado civil formal — quando o cadastro respondeu
  // essa pergunta (uniao_estavel não-NULL), a qualificação declara
  // expressamente: "solteiro e declara não conviver em união estável" ou
  // "solteiro e declara conviver em união estável" (mesma frase trocando
  // "solteiro" pelo estado civil real).
  const pedeUniaoEstavel =
    c.estado_civil != null && ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL.includes(c.estado_civil);
  const estadoCivil =
    pedeUniaoEstavel && c.uniao_estavel != null
      ? `${(c.estado_civil ?? "").toLowerCase()} e declara ${c.uniao_estavel ? "" : "não "}conviver em união estável`
      : (c.estado_civil ?? "").toLowerCase();
  const profissao = c.profissao ?? c.cat_profissao ?? "";

  const rgTexto = c.rg ? `RG nº ${c.rg}${c.expedicao ? `/${c.expedicao}` : ""}` : "";
  const documentoNumero = c.cpf ? `CPF nº ${formatarCpf(c.cpf)}` : c.cnpj ? `CNPJ nº ${formatCnpj(c.cnpj)}` : "";
  let identificacao = "";
  if (rgTexto && documentoNumero) {
    identificacao = `portador(a) da carteira de identidade ${rgTexto} e inscrito(a) sob ${documentoNumero}`;
  } else if (rgTexto) {
    identificacao = `portador(a) da carteira de identidade ${rgTexto}`;
  } else if (documentoNumero) {
    identificacao = `inscrito(a) sob ${documentoNumero}`;
  }

  const telefoneTexto = c.telefone ? `portador(a) do telefone para contato ${formatTelefone(c.telefone)}` : "";
  const emailTexto = c.email ? `e-mail eletrônico: ${c.email}` : "";
  const contato = telefoneTexto && emailTexto ? `${telefoneTexto} e ${emailTexto}` : telefoneTexto || emailTexto;

  const partes = [
    c.nome,
    nacionalidade,
    estadoCivil || null,
    profissao || null,
    identificacao || null,
    contato || null,
    endereco ? `residente e domiciliado(a) a ${endereco}` : null
  ].filter((p): p is string => Boolean(p));
  return partes.join(", ");
}

// Junta dois cônjuges (conjuge_id apontando um pro outro — ver comentário em
// prisma/schema.prisma) num parágrafo único de qualificação, em vez de dois
// parágrafos independentes juntados por "e" como listaComE faria com
// qualquer outro par de partes sem vínculo. Quando os dois moram no mesmo
// endereço, a frase de residência aparece só uma vez no final ("ambos
// residentes e domiciliados..."); quando os endereços são diferentes (raro,
// mas possível), cada um mantém o próprio endereço.
function qualificacaoConjuntaTexto(a: ClienteComEndereco, b: ClienteComEndereco): string {
  const generoB = b.sexo === "Mulher" ? "sua cônjuge" : "seu cônjuge";
  const enderecoA = enderecoQualificacaoTexto(a);
  const enderecoB = enderecoQualificacaoTexto(b);
  const mesmoEndereco = Boolean(enderecoA) && enderecoA === enderecoB;

  const qualA = qualificacaoTexto(a);
  const qualBCompleta = qualificacaoTexto(b, { omitirEndereco: mesmoEndereco });
  const qualBSemNome = qualBCompleta.startsWith(`${b.nome}, `) ? qualBCompleta.slice(b.nome.length + 2) : qualBCompleta;

  const fechamento = mesmoEndereco ? ", ambos residentes e domiciliados no mesmo endereço acima" : "";

  return `${qualA}, ${generoB} ${b.nome}, ${qualBSemNome}${fechamento}`;
}

// Monta a lista de parágrafos de qualificação de um grupo de partes
// (proprietários, interessados etc.), juntando em um parágrafo só quem tem
// vínculo de cônjuge declarado entre si (conjuge_id) — o resultado ainda
// precisa passar por listaComE pra virar o texto final com "e" antes do
// último item. Cada cliente só entra numa junção (o primeiro encontrado
// "consome" o par); os demais seguem cada um com seu próprio parágrafo.
function qualificacoesComConjuge(clientes: ClienteComEndereco[]): string[] {
  const usados = new Set<string>();
  const resultado: string[] = [];
  for (const c of clientes) {
    if (!c.id || usados.has(c.id)) continue;
    const parceiro = c.conjuge_id ? clientes.find((x) => x.id === c.conjuge_id) : undefined;
    if (parceiro?.id && !usados.has(parceiro.id)) {
      resultado.push(qualificacaoConjuntaTexto(c, parceiro));
      usados.add(c.id);
      usados.add(parceiro.id);
    } else {
      resultado.push(qualificacaoTexto(c));
      usados.add(c.id);
    }
  }
  return resultado;
}

// Busca, pra cada cliente Pessoa Jurídica da lista, o sócio de ordem 0
// (representante legal — ver clientes_socios) e devolve pronto pra ser
// anexado ao objeto do cliente antes de chamar qualificacaoTexto/
// qualificacoesComConjuge. Clientes sem nenhum sócio cadastrado (ou Pessoa
// Física, que nunca aparece aqui como pj_cliente_id) simplesmente não
// aparecem no Map devolvido.
async function buscarSociosRepresentantes(clienteIds: string[]): Promise<Map<string, ClienteComEndereco>> {
  const idsValidos = clienteIds.filter((id): id is string => Boolean(id));
  if (idsValidos.length === 0) return new Map();

  const vinculos = await prisma.clientes_socios.findMany({
    where: { pj_cliente_id: { in: idsValidos }, ordem: 0 },
    include: { socio: { include: { cidades: true, estados: true } } }
  });

  const mapa = new Map<string, ClienteComEndereco>();
  for (const v of vinculos) {
    mapa.set(v.pj_cliente_id, v.socio);
  }
  return mapa;
}

// Anexa socio_representante (quando existir) a cada cliente PJ da lista —
// usado logo depois de buscar proprietários/interessados/contratante, antes
// de chamar qualificacaoTexto/qualificacoesComConjuge.
async function comSociosRepresentantes<T extends ClienteComEndereco>(clientes: T[]): Promise<T[]> {
  const mapa = await buscarSociosRepresentantes(clientes.map((c) => c.id ?? ""));
  if (mapa.size === 0) return clientes;
  return clientes.map((c) => (c.id && mapa.has(c.id) ? { ...c, socio_representante: mapa.get(c.id) } : c));
}

// Nem todo cliente tem banco_id vinculado à tabela bancos (parte da base
// veio de planilha antiga só com o código do banco em texto livre) — antes
// disso o nome do banco saía em branco no contrato mesmo já tendo um código
// digitado no cadastro, o que parecia "sumir" a informação. Resolve por
// código quando a ligação com a tabela bancos ainda não foi feita.
async function resolverBanco(cliente: {
  bancos: { nome: string; codigo: string | null } | null;
  codigo_banco: string | null;
}): Promise<{ nome: string; codigo: string }> {
  if (cliente.bancos) {
    return { nome: cliente.bancos.nome, codigo: cliente.bancos.codigo ?? cliente.codigo_banco ?? "" };
  }
  if (cliente.codigo_banco) {
    const encontrado = await prisma.bancos.findFirst({ where: { codigo: cliente.codigo_banco } });
    if (encontrado) return { nome: encontrado.nome, codigo: encontrado.codigo ?? cliente.codigo_banco };
    return { nome: "", codigo: cliente.codigo_banco };
  }
  return { nome: "", codigo: "" };
}

// Bloco de assinatura de uma parte: linha em branco + nome + documento +
// papel (VENDEDOR(A), COMPRADOR(A) etc.), um por parágrafo (linebreaks:
// true já está configurado no Docxtemplater, então "\n" vira quebra real).
function blocoAssinatura(nome: string, documento: string, papel: string): string {
  return `___________________________\n${nome}\n${documento}\n${papel}`;
}

// Mesmo bloco de assinatura, mas decide sozinho o texto do documento a
// partir do cliente: Pessoa Física assina normal (nome + CPF); Pessoa
// Jurídica assina "p.p." (por procuração/representação) o sócio-
// administrador (ordem 0 em clientes_socios — ver socio_representante em
// ClienteComEndereco), que é quem tem poder de assinar pela empresa.
function blocoAssinaturaCliente(c: ClienteComEndereco, papel: string): string {
  if (ehPessoaJuridica(c) && c.socio_representante) {
    const s = c.socio_representante;
    return blocoAssinatura(c.nome, `${docTexto(c)}\np.p. ${s.nome} - ${docTexto(s)}`, papel);
  }
  return blocoAssinatura(c.nome, docTexto(c), papel);
}

// Uma linha de condição de pagamento por extenso: antes só entravam Tipo,
// Valor e Forma de pagamento no contrato — Parcelas, Momento e Data de
// pagamento ficavam de fora do texto mesmo já preenchidos no cadastro.
function linhaCondicaoPagamento(c: {
  tipo: string | null;
  valor: unknown;
  forma_pagamento: string | null;
  parcelas: number | null;
  momento: string | null;
  data_pagamento: Date | null;
}): string {
  const partes = [
    // Pedido do usuário (11/08/2026): valor sempre escrito por extenso
    // entre parênteses aqui também, igual já era feito em ValorTransacao e
    // nos honorários — antes só saía o número ("R$ 8.000,00"), sem o "(oito
    // mil reais)" que o contrato pede em toda cláusula de valor.
    `${c.tipo ?? "Parcela"}: R$ ${valorComExtenso(Number(c.valor))}`,
    c.parcelas ? `em ${c.parcelas}x` : null,
    c.forma_pagamento ? `forma de pagamento ${c.forma_pagamento}` : null,
    c.momento ? `no momento ${c.momento}` : null,
    c.data_pagamento ? `com vencimento em ${dataCurta(c.data_pagamento)}` : null
  ].filter((p): p is string => Boolean(p));
  return partes.join(", ");
}

// Dados bancários fixos da própria imobiliária (JV Serviços de Engenharia,
// Consultoria e Negócios Imobiliários) — sempre a mesma conta/CNPJ,
// independente da loja (Porto Velho ou Jaru) da transação. Usado no bloco
// de honorários do contrato de Compra e Venda (item "Imobiliária /
// Intermediadora", sempre o último da lista).
const IMOBILIARIA_DADOS_BANCARIOS = {
  razaoSocial: "JV SERVIÇOS DE ENGENHARIA, CONSULTORIA E NEGÓCIOS IMOBILIÁRIOS LTDA",
  banco: "748 – Banco Cooperativo Sicredi S.A. – Bansicredi",
  agencia: "0821",
  conta: "75738-8",
  cnpjPix: "30.902.268/0002-60"
};

type ParceiroComBanco = {
  nome: string;
  empresa?: string | null;
  funcao?: string | null;
  cpf?: string | null;
  bancos: { nome: string; codigo: string | null } | null;
  codigo_banco: string | null;
  agencia: string | null;
  conta: string | null;
  tipo_pix: string | null;
  pix: string | null;
};

// Bloco "Banco / Agência / Conta / Pix {tipo}" de uma pessoa física
// (corretor da imobiliária ou corretor parceiro externo) — um item do
// honorário no contrato de Compra e Venda.
function detalhesBancariosPessoa(p: ParceiroComBanco): string {
  const banco = p.bancos?.nome ?? p.codigo_banco ?? "—";
  const codigo = p.bancos?.codigo ?? p.codigo_banco ?? "";
  const linhas = [`Banco: ${banco}${codigo ? ` / ${codigo}` : ""}`, `Agência: ${p.agencia ?? "—"}`, `Conta: ${p.conta ?? "—"}`];
  if (p.pix) linhas.push(`Pix${p.tipo_pix ? ` ${p.tipo_pix}` : ""}: ${p.pix}`);
  return linhas.join("\n");
}

// Bloco "Banco / Agência / Conta Corrente / Razão Social / PIX (CNPJ)" de
// uma empresa (imobiliária parceira externa) — parceiros não têm campo de
// CNPJ próprio, então usa o "cpf" cadastrado quando tiver 14 dígitos
// (é onde o CNPJ de um parceiro pessoa jurídica acaba ficando gravado).
function detalhesBancariosEmpresa(razaoSocial: string, p: ParceiroComBanco): string {
  const banco = p.bancos?.nome ?? p.codigo_banco ?? "—";
  const codigo = p.bancos?.codigo ?? p.codigo_banco ?? "";
  const linhas = [
    `Banco: ${banco}${codigo ? ` / ${codigo}` : ""}`,
    `Agência: ${p.agencia ?? "—"}`,
    `Conta Corrente: ${p.conta ?? "—"}`,
    `Razão Social: ${razaoSocial}`
  ];
  const digitosCpf = p.cpf ? p.cpf.replace(/\D/g, "") : "";
  if (digitosCpf.length === 14) {
    linhas.push(`PIX (CNPJ): ${formatCnpj(p.cpf)}`);
  } else if (p.pix) {
    linhas.push(`Pix${p.tipo_pix ? ` ${p.tipo_pix}` : ""}: ${p.pix}`);
  }
  return linhas.join("\n");
}

// Mesmo bloco "empresa", mas com os dados fixos da própria imobiliária —
// não depende de nenhum registro de parceiro.
function detalhesBancariosImobiliariaPropria(): string {
  const d = IMOBILIARIA_DADOS_BANCARIOS;
  return [
    `Banco: ${d.banco}`,
    `Agência: ${d.agencia}`,
    `Conta Corrente: ${d.conta}`,
    `Razão Social: ${d.razaoSocial}`,
    `PIX (CNPJ): ${d.cnpjPix}`
  ].join("\n");
}

function valorComExtenso(valor: number): string {
  return `${numero(valor)} (${valorPorExtenso(valor)})`;
}

// Finalidade da locação (Residencial/Comercial/Mista) já escrita como
// complemento de "utilizado exclusivamente para ...". Sem finalidade cadastrada
// não inventa uso — cai numa frase neutra em vez de assumir "residencial".
function finalidadeUsoTexto(finalidade: string | null | undefined): string {
  switch (finalidade) {
    case "Residencial":
      return "fins residenciais";
    case "Comercial":
      return "fins comerciais";
    case "Mista":
      return "fins residenciais e comerciais";
    default:
      return "a finalidade ajustada entre as partes";
  }
}

async function montarDadosTransacao(
  tipoDocumento: "contrato_locacao" | "contrato_locacao_sem_administracao" | "contrato_compra_venda",
  transacaoId: string
): Promise<Record<string, unknown>> {
  const t = await prisma.transacoes.findUnique({
    where: { id: transacaoId },
    include: {
      imoveis: {
        include: {
          imoveis_proprietarios: {
            orderBy: { ordem: "asc" },
            include: { clientes: { include: { cidades: true, estados: true, bancos: true } } }
          }
        }
      },
      transacoes_contrapartes: {
        orderBy: { ordem: "asc" },
        include: { clientes: { include: { cidades: true, estados: true, bancos: true } } }
      },
      lojas: true,
      adm_imoveis: true,
      condicoes_pagamento: true,
      parceiros_transacoes_corretor_proprietario_idToparceiros: { include: { bancos: true } },
      parceiros_transacoes_corretor_contraparte_idToparceiros: { include: { bancos: true } },
      parceiros_transacoes_parceiro_externo_idToparceiros: { include: { bancos: true } }
    }
  });
  if (!t) throw new Error(`Transação "${transacaoId}" não encontrada.`);

  const proprietariosBrutos = t.imoveis?.imoveis_proprietarios.map((v) => v.clientes) ?? [];
  const interessadosBrutos = t.transacoes_contrapartes.map((v) => v.clientes);
  if (proprietariosBrutos.length === 0) {
    throw new Error(
      "O imóvel desta transação não tem nenhum proprietário cadastrado — adicione ao menos um em Imóveis antes de gerar o contrato."
    );
  }
  if (interessadosBrutos.length === 0) {
    throw new Error("Esta transação não tem nenhum Cliente Interessado cadastrado — adicione ao menos um.");
  }

  // Sócio-administrador (representante legal) de cada Pessoa Jurídica
  // envolvida — buscado à parte e anexado antes de montar a qualificação
  // (ver comentário completo em qualificacaoTexto/buscarSociosRepresentantes).
  const proprietarios = await comSociosRepresentantes(proprietariosBrutos);
  const interessados = await comSociosRepresentantes(interessadosBrutos);

  // Data impressa como "assinatura" no contrato: a data de assinatura que o
  // administrativo cadastrou (quando já existe) ou, se ainda não existe — caso
  // de toda transação nova —, o dia em que o documento está sendo GERADO
  // (hoje em Porto Velho, não o dia UTC do servidor). A data de assinatura do
  // cadastro continua só do administrativo: gerar o contrato não grava nada.
  const hoje = hojeComoDataCalendario();
  const dataAssinaturaContrato = t.data_assinatura ?? hoje;
  const idTransacao = t.id_legado ?? t.id;

  // Os dois contratos de locação (com e sem administração) usam o mesmo
  // conjunto de dados — só o texto das cláusulas no .docx muda. O modelo
  // "sem administração" usa, além disso, os 4 campos do LOCADOR
  // (EstadoCivilCliente/ProficaoCliente/EmailCliente/TelefoneCliente) —
  // incluídos aqui pros dois (o .docx "com administração" simplesmente não
  // os referencia).
  if (tipoDocumento !== "contrato_compra_venda") {
    const primeiroInteressado = interessados[0];
    const primeiroProprietario = proprietarios[0];
    return {
      TipoCliente: listaComE(qualificacoesComConjuge(proprietarios)),
      TipoClienteCliente1: listaComE(qualificacoesComConjuge(interessados)),
      Cliente: proprietarios.map((c) => c.nome).join(", "),
      "Cpf/Cnpj": proprietarios.map(docTexto).join(", "),
      EstadoCivilCliente: primeiroProprietario.estado_civil ?? "",
      ProficaoCliente: primeiroProprietario.profissao ?? primeiroProprietario.cat_profissao ?? "",
      EmailCliente: primeiroProprietario.email ?? "",
      TelefoneCliente: formatTelefone(primeiroProprietario.telefone),
      Cliente1: interessados.map((c) => c.nome).join(", "),
      "Cpf/CnpjCliente1": interessados.map(docTexto).join(", "),
      EstadoCivilCliente1: primeiroInteressado.estado_civil ?? "",
      ProficaoCliente1: primeiroInteressado.profissao ?? primeiroInteressado.cat_profissao ?? "",
      EmailCliente1: primeiroInteressado.email ?? "",
      TelefoneCliente1: formatTelefone(primeiroInteressado.telefone),
      TipoImovel: t.imoveis?.tipo_imovel ?? "",
      EnderecoImovel: t.imoveis?.endereco ?? "",
      Inscricao: formatInscricao(t.imoveis?.inscricao),
      Matricula: t.imoveis?.matricula ?? "",
      // uc_caerd/uc_energisa vivem no cadastro da Administração (quando essa
      // locação está vinculada a uma) — a transação de locação em si não
      // tem esses campos.
      UcEnergisa: t.adm_imoveis?.uc_energisa ?? "",
      UcCaerd: t.adm_imoveis?.uc_caerd ?? "",
      Observacao: t.observacao ?? "",
      TextoFinalidadeLocacao: t.finalidade_locacao ?? "",
      // Frase pronta pra cláusula 1.2 do contrato de locação COM administração
      // ("O imóvel será utilizado exclusivamente para {{FinalidadeUso}}, ...") —
      // TextoFinalidadeLocacao sozinho ("Residencial") não encaixa na frase.
      FinalidadeUso: finalidadeUsoTexto(t.finalidade_locacao),
      PrazoContrato: t.prazo_contrato_meses ?? "",
      // Sem administração (fluxo controlado): a data só existe depois de assinado, então antes disso sai em branco.
      DataAssinatura: tipoDocumento === "contrato_locacao_sem_administracao" && !t.data_assinatura ? "____/____/______" : dataCurta(dataAssinaturaContrato),
      // Sem Data de vencimento cadastrada (transação nova do portal, antes do
      // administrativo informar a assinatura), calcula o término pelo prazo
      // a partir da data impressa em "Início" — mesma conta do formulário do
      // administrativo (assinatura + meses). Sem prazo, fica em branco.
      DataVencimento: tipoDocumento === "contrato_locacao_sem_administracao" && !t.data_assinatura && !t.data_vencimento ? "____/____/______" : dataCurta(t.data_vencimento ?? terminoPeloPrazo(dataAssinaturaContrato, t.prazo_contrato_meses)),
      ValorTransacao: numero(t.valor_transacao),
      DiaVencimento: t.dia_vencimento ?? "",
      FormaPagamento: t.forma_pagamento ?? "",
      Encargos: (t.encargos ?? []).length > 0 ? ` ${(t.encargos ?? []).join(", ")}.` : " nenhum encargo adicional.",
      Garantia: t.garantia ?? "",
      ValorCaucao: t.valor_caucao != null ? numero(t.valor_caucao) : "",
      PgCaucao: t.pg_caucao ?? "",
      Loja: t.lojas.nome,
      DataAssinaturaExtenso: tipoDocumento === "contrato_locacao_sem_administracao" && !t.data_assinatura ? "____ de ____________________ de ______" : dataPorExtenso(dataAssinaturaContrato),
      // Rodapé: identificador da transação e, se vinculada a uma
      // administração, o identificador dela também.
      IdTransacao: idTransacao,
      IdAdmImovel: t.adm_imoveis?.id_legado ?? t.adm_imoveis?.id ?? ""
    };
  }

  const corretorProprietario = t.parceiros_transacoes_corretor_proprietario_idToparceiros;
  const corretorContraparte = t.parceiros_transacoes_corretor_contraparte_idToparceiros;
  const parceiroExterno = t.parceiros_transacoes_parceiro_externo_idToparceiros;
  const primeiroVendedor = proprietarios[0];
  const bancoVendedor = await resolverBanco(primeiroVendedor);

  // Rateio do honorário — mesmo cálculo ao vivo já usado no formulário de
  // Comissionamento (ver TransacaoForm): valor total primeiro, parceria
  // (se tiver) descontada antes, e só depois divide o restante entre
  // corretor do proprietário, corretor da contraparte e imobiliária.
  const honorarioTotal = Number(t.valor_transacao) * Number(t.porc_honorario ?? 0);
  const valorParceria = t.tem_parceria ? honorarioTotal * Number(t.porc_parceria ?? 0) : 0;
  const restanteRateio = honorarioTotal - valorParceria;
  const valorCorretorProprietario = restanteRateio * Number(t.porc_corretor_proprietario ?? 0);
  const valorCorretorContraparte = restanteRateio * Number(t.porc_corretor_contraparte ?? 0);
  // % da imobiliária gravada; se veio 0 (transação criada pelo portal antes do
  // admin abrir o Comissionamento), usa o que sobra depois dos corretores —
  // mesma regra do formulário —, senão o contrato saía sem a conta da imobiliária.
  const somaCorretores = Number(t.porc_corretor_proprietario ?? 0) + Number(t.porc_corretor_contraparte ?? 0);
  const porcImobiliariaEfetiva =
    Number(t.porc_imobiliaria ?? 0) > 0 ? Number(t.porc_imobiliaria) : Math.max(0, 1 - somaCorretores);
  const valorImobiliaria = restanteRateio * porcImobiliariaEfetiva;

  // Quando o corretor do proprietário e o da contraparte são a mesma
  // pessoa (comum — o próprio cliente já indica o corretor de confiança
  // pros dois lados), unifica num item só somando os honorários, em vez
  // de listar o mesmo corretor duas vezes com valores separados.
  const mesmoCorretorDosDoisLados = Boolean(
    corretorProprietario && corretorContraparte && corretorProprietario.id === corretorContraparte.id
  );

  // Lista de itens do pagamento de honorários (a, b, c...) — ordem fixa:
  // parceria (se tiver) sempre primeiro, depois o(s) corretor(es), e a
  // imobiliária própria sempre por último com os dados bancários fixos
  // dela (mesma conta/CNPJ pras duas lojas). Cada item vira um bloco no
  // template (contrato_compra_venda.docx, loop {{#Honorarios}}), com
  // "Valor:" em negrito de verdade — formatado direto no .docx, não dá
  // pra fazer isso só com texto substituído.
  type ItemHonorario = { titulo: string; detalhes: string; valor: number };
  const itensHonorario: ItemHonorario[] = [];

  if (t.tem_parceria && parceiroExterno) {
    const ehEmpresa = parceiroExterno.funcao === "Imobiliária Externa";
    itensHonorario.push({
      titulo: ehEmpresa
        ? `Imobiliária parceira: ${parceiroExterno.empresa || parceiroExterno.nome}`
        : `Corretor parceiro: ${parceiroExterno.nome}`,
      detalhes: ehEmpresa
        ? detalhesBancariosEmpresa(parceiroExterno.empresa || parceiroExterno.nome, parceiroExterno)
        : detalhesBancariosPessoa(parceiroExterno),
      valor: valorParceria
    });
  }

  if (mesmoCorretorDosDoisLados && corretorProprietario) {
    itensHonorario.push({
      titulo: `Corretor único: ${corretorProprietario.nome}`,
      detalhes: detalhesBancariosPessoa(corretorProprietario),
      valor: valorCorretorProprietario + valorCorretorContraparte
    });
  } else {
    if (corretorProprietario) {
      itensHonorario.push({
        titulo: `Corretor do proprietário: ${corretorProprietario.nome}`,
        detalhes: detalhesBancariosPessoa(corretorProprietario),
        valor: valorCorretorProprietario
      });
    }
    if (corretorContraparte) {
      itensHonorario.push({
        titulo: `Corretor da contraparte: ${corretorContraparte.nome}`,
        detalhes: detalhesBancariosPessoa(corretorContraparte),
        valor: valorCorretorContraparte
      });
    }
  }

  if (porcImobiliariaEfetiva > 0) {
    itensHonorario.push({
      titulo: `Imobiliária / Intermediadora: ${IMOBILIARIA_DADOS_BANCARIOS.razaoSocial}`,
      detalhes: detalhesBancariosImobiliariaPropria(),
      valor: valorImobiliaria
    });
  }

  if (itensHonorario.length === 0) {
    itensHonorario.push({ titulo: "A combinar entre as partes", detalhes: "", valor: 0 });
  }

  const Honorarios = itensHonorario.map((item, indice) => ({
    Letra: String.fromCharCode(97 + indice),
    Titulo: item.titulo,
    Detalhes: item.detalhes,
    ValorTexto: valorComExtenso(item.valor)
  }));

  return {
    QualificacaoVendedor: listaComE(qualificacoesComConjuge(proprietarios)),
    QualificacaoComprador: listaComE(qualificacoesComConjuge(interessados)),
    TextoObjetoImovel:
      `O imóvel objeto deste contrato é o localizado em ${t.imoveis?.endereco ?? "endereço não informado"}` +
      `${t.imoveis?.matricula ? `, matrícula nº ${t.imoveis.matricula}` : ""}` +
      `${t.imoveis?.inscricao ? `, inscrição imobiliária ${formatInscricao(t.imoveis.inscricao)}` : ""}` +
      `${t.imoveis?.descricao ? `, com a seguinte descrição: ${t.imoveis.descricao}` : ""}`,
    ValorTransacao: `${numero(t.valor_transacao)} (${valorPorExtenso(Number(t.valor_transacao))})`,
    CondicoesPagamento: t.condicoes_pagamento.map(linhaCondicaoPagamento).join("\n"),
    BancoVendedor: bancoVendedor.nome,
    CodigoBancoVendedor: bancoVendedor.codigo,
    AgenciaVendedor: primeiroVendedor.agencia ?? "",
    ContaVendedor: primeiroVendedor.conta ?? "",
    TipoPixVendedor: primeiroVendedor.tipo_pix ?? "",
    PixVendedor: primeiroVendedor.pix ?? "",
    Honorarios,
    Chave: t.chave ?? "",
    Loja: t.lojas.nome,
    // Contrato de compra e venda: a data só existe depois de assinado (o administrativo lança no cadastro), então
    // antes disso sai o espaço em branco para preencher à mão — não o dia em que o documento foi gerado.
    DataAssinaturaExtenso: t.data_assinatura ? dataPorExtenso(t.data_assinatura) : "____ de ____________________ de ______",
    TextoAssinaturas: [
      ...proprietarios.map((c) => blocoAssinaturaCliente(c, "VENDEDOR(A)")),
      ...interessados.map((c) => blocoAssinaturaCliente(c, "COMPRADOR(A)"))
    ].join("\n\n"),
    TextoAssinaturasCorretores: [corretorProprietario, corretorContraparte]
      .filter((p, i, arr): p is NonNullable<typeof p> => Boolean(p) && arr.findIndex((x) => x?.id === p?.id) === i)
      .map((p) => blocoAssinatura(p.nome, `CRECI ${p.creci ?? "—"}`, "CORRETOR(A)"))
      .join("\n\n"),
    // Rodapé.
    IdTransacao: idTransacao
  };
}

async function montarDadosGestao(gestaoId: string): Promise<Record<string, unknown>> {
  const g = await prisma.gestoes.findUnique({
    where: { id: gestaoId },
    include: { clientes: true, imoveis: true }
  });
  if (!g) throw new Error(`Gestão "${gestaoId}" não encontrada.`);

  return {
    proprietario_nome: g.clientes.nome,
    imovel_endereco: g.imoveis.endereco ?? "",
    valor_venda: numero(g.valor_venda),
    prazo_gestao_meses: g.prazo_gestao_meses ?? "",
    porc_honorario: percentual(g.porc_honorario),
    data_emissao: dataCurta(new Date())
  };
}

// Contrato de Gestão (Captação Exclusiva) — nasce do formulário "Elaboração
// de Contrato de Gestão" no portal do corretor. gestoes.cliente_id guarda
// o CONTRATANTE principal (primeiro cliente preenchido no formulário, o
// único que aparece na qualificação do corpo do contrato); os demais
// clientes que o corretor tiver cadastrado no mesmo formulário entram como
// mais proprietários do imóvel (imoveis_proprietarios, mesmo padrão do
// contrato de administração) e só aparecem no bloco de assinatura, via
// AssinaturasAdicionais.
async function montarDadosContratoGestao(gestaoId: string): Promise<Record<string, unknown>> {
  const g = await prisma.gestoes.findUnique({
    where: { id: gestaoId },
    include: {
      clientes: { include: { cidades: true, estados: true } },
      parceiros: true,
      imoveis: {
        include: {
          cidades: true,
          estados: true,
          imoveis_proprietarios: {
            orderBy: { ordem: "asc" },
            include: { clientes: { include: { cidades: true, estados: true } } }
          }
        }
      }
    }
  });
  if (!g) throw new Error(`Gestão "${gestaoId}" não encontrada.`);

  const demaisProprietariosBrutos = g.imoveis.imoveis_proprietarios
    .map((v) => v.clientes)
    .filter((c) => c.id !== g.clientes.id);

  // Sócio-administrador (representante legal) do contratante principal e
  // dos demais proprietários, quando algum deles for Pessoa Jurídica — mesmo
  // padrão de montarDadosTransacao (ver comentário completo lá).
  const [principal] = await comSociosRepresentantes([g.clientes]);
  const demaisProprietarios = await comSociosRepresentantes(demaisProprietariosBrutos);

  const hoje = hojeComoDataCalendario();

  return {
    NomeRazaoSocial: principal.nome,
    RG: principal.rg ?? "",
    CpfCnpj: docTexto(principal),
    EnderecoCompleto: enderecoClienteCompleto(principal),
    Nacionalidade: ehPessoaJuridica(principal) ? "" : nacionalidadeTexto(principal),
    EstadoCivil: principal.estado_civil ?? "",
    Email: principal.email ?? "",
    TelefoneCelular: formatTelefone(principal.telefone),
    // O formulário do portal só pede um telefone — Telefone reserva fica em
    // branco no contrato até um dia existir um segundo campo de telefone no
    // cadastro de Cliente.
    TelefoneReserva: "",
    AssinaturasAdicionais:
      demaisProprietarios.length > 0
        ? demaisProprietarios.map((c) => blocoAssinaturaCliente(c, "CONTRATANTE")).join("\n\n")
        : "",
    TipoImovel: g.imoveis.tipo_imovel ?? "",
    Rua: g.imoveis.rua ?? "",
    Numero: g.imoveis.n_predial ?? "",
    Complemento: g.imoveis.complemento ?? "",
    Bairro: g.imoveis.bairro ?? "",
    // Mesmo par Cidade/Estado alimenta a cláusula de Foro e a linha de
    // local/data perto da assinatura — faz sentido nos dois casos, já que o
    // foro de um contrato de gestão é o da comarca onde fica o imóvel.
    Cidade: g.imoveis.cidades?.nome ?? "",
    Estado: g.imoveis.estados?.nome ?? "",
    NumeroMatricula: g.imoveis.matricula ?? "",
    InscricaoMunicipal: formatInscricao(g.imoveis.inscricao),
    ValorImovel: numero(g.valor_venda),
    PrazoGestao: g.prazo_gestao_dias ?? "",
    PorcentagemHonorarios: percentual(g.porc_honorario),
    DataFechamento: dataCurta(g.data_assinatura ?? hoje),
    Corretor: g.parceiros?.nome ?? "",
    CorretorCpf: formatarCpf(g.parceiros?.cpf ?? ""),
    Creci: g.parceiros?.creci ?? ""
  };
}

// Ficha de Captação de Imóvel (sem gestão/exclusividade). Mesma base do Contrato de Gestão (cliente principal,
// demais proprietários só na assinatura, imóvel, corretor) + o que o corretor marcou na ficha
// (gestoes.ficha, ver lib/gestoes/ficha.ts): cada lista chega como "(X) Opção   (  ) Opção ...".
export async function montarDadosFichaCaptacao(gestaoId: string): Promise<Record<string, unknown>> {
  const g = await prisma.gestoes.findUnique({
    where: { id: gestaoId },
    include: {
      clientes: { include: { cidades: true, estados: true } },
      parceiros: true,
      imoveis: {
        include: {
          cidades: true,
          estados: true,
          imoveis_proprietarios: { orderBy: { ordem: "asc" }, include: { clientes: { include: { cidades: true, estados: true } } } }
        }
      }
    }
  });
  if (!g) throw new Error(`Ficha de captação "${gestaoId}" não encontrada.`);

  const ficha = fichaDoJson(g.ficha);
  const demais = g.imoveis.imoveis_proprietarios.map((v) => v.clientes).filter((c) => c.id !== g.clientes.id);
  const [principal] = await comSociosRepresentantes([g.clientes]);
  const demaisProprietarios = await comSociosRepresentantes(demais);

  const campo = (id: string) => ficha.campos[id] ?? "";
  const moeda = (id: string) => (campo(id) ? `R$ ${numero(valorEditavelParaDecimal(campo(id)))}` : "");
  const data = (id: string) => (campo(id) ? dataCurta(new Date(`${campo(id)}T00:00:00Z`)) : "");
  const escolha = (id: string) => {
    const e = ESCOLHAS_FICHA.find((x) => x.id === id)!;
    return marcarOpcoes(e.opcoes, ficha.escolhas[id]);
  };
  const grupo = (id: string) => {
    const gr = GRUPOS_FICHA.find((x) => x.id === id)!;
    return marcarOpcoes(gr.opcoes, ficha.grupos[id]);
  };

  const enderecoImovel = [
    [g.imoveis.rua, g.imoveis.n_predial].filter(Boolean).join(", ") || null,
    g.imoveis.complemento
  ]
    .filter((p): p is string => Boolean(p))
    .join(" - ");
  const hoje = hojeComoDataCalendario();

  const dados: Record<string, unknown> = {
    TipoImovel: g.imoveis.tipo_imovel ?? "",
    DataFicha: dataCurta(g.data_assinatura ?? hoje),
    Corretor: g.parceiros?.nome ?? "",
    Creci: g.parceiros?.creci ?? "",
    NomeRazaoSocial: principal.nome,
    CpfCnpj: docTexto(principal),
    RG: principal.rg ?? "",
    Email: principal.email ?? "",
    Telefones: formatTelefone(principal.telefone),
    AssinaturasAdicionais: demaisProprietarios.length > 0 ? demaisProprietarios.map((c) => blocoAssinaturaCliente(c, "PROPRIETÁRIO(A)")).join("\n\n") : "",
    ValorVenda: g.valor_venda != null ? `R$ ${numero(g.valor_venda)}` : "",
    ValorLocacao: moeda("valorLocacao"),
    Padrao: escolha("padrao"),
    Finalidade: campo("finalidade"),
    Financiado: escolha("financiado"),
    Localizacao: escolha("localizacao"),
    NomeEdificio: campo("nomeEdificio"),
    NomeCondominio: campo("nomeCondominio"),
    ValorCondominio: moeda("valorCondominio"),
    ValorIptu: moeda("valorIptu"),
    Situacao: escolha("situacao"),
    OcupadoAte: data("ocupadoAte"),
    Pelo: escolha("pelo"),
    AutorizadoNegociacao: escolha("autorizadoNegociacao"),
    Exclusividade: escolha("exclusividade"),
    InicioContrato: data("inicioContrato"),
    ValidadeDias: campo("validadeDias") ? `${campo("validadeDias")} dias` : "",
    CondicaoComercial: campo("condicaoComercial"),
    UsouFgts: escolha("usouFgts"),
    AreaTotal: campo("areaTotal") ? `${campo("areaTotal")} m²` : "",
    AreaUtil: campo("areaUtil") ? `${campo("areaUtil")} m²` : "",
    AreaExterna: campo("areaExterna") ? `${campo("areaExterna")} m²` : "",
    Face: escolha("face"),
    Piso: grupo("piso"),
    Armarios: grupo("armarios"),
    Intima: grupo("intima"),
    Social: grupo("social"),
    Lazer: grupo("lazer"),
    Servicos: grupo("servicos"),
    Infraestrutura: grupo("infra"),
    CaracteristicasObs: ficha.caracteristicasObs,
    EnderecoImovel: enderecoImovel,
    Bairro: g.imoveis.bairro ?? "",
    Cidade: g.imoveis.cidades?.nome ?? "",
    Cep: g.imoveis.cep ?? "",
    LocalChave: campo("localChave"),
    AnoConstrucao: campo("anoConstrucao"),
    AnoReforma: campo("anoReforma"),
    NumeroMatricula: g.imoveis.matricula ?? "",
    InscricaoMunicipal: formatInscricao(g.imoveis.inscricao),
    Eletricidade: campo("eletricidade"),
    Agua: campo("agua"),
    Placa: escolha("placa"),
    DescricaoAnuncios: ficha.descricaoAnuncios,
    ComentarioInterno: ficha.comentarioInterno,
    PorcentagemHonorarios: percentual(g.porc_honorario),
    IdFicha: g.id_legado ?? g.id.slice(0, 8)
  };
  void CAMPOS_FICHA;
  return dados;
}

// Proposta de Compra e Venda — nasce do formulário homônimo no portal do
// corretor (app/portal/proposta/novo). Diferente do Contrato de Gestão, o
// imóvel NUNCA é um registro real de `imoveis`: rua/número/complemento/
// bairro/cidade/estado/descrição ficam gravados só como texto direto nesta
// linha de `propostas` (a proposta normalmente é sobre imóvel externo, sem
// proprietário cadastrado). ValorProposta segue o mesmo padrão de
// ValorTransacao do contrato de compra e venda: número + por extenso.
async function montarDadosProposta(propostaId: string): Promise<Record<string, unknown>> {
  const p = await prisma.propostas.findUnique({
    where: { id: propostaId },
    include: {
      clientes: { include: { cidades: true, estados: true } },
      parceiros: true
    }
  });
  if (!p) throw new Error(`Proposta "${propostaId}" não encontrada.`);

  const cliente = p.clientes;

  return {
    ParceiroCorretor: p.parceiros?.nome ?? "",
    NomeRazaoSocial: cliente.nome,
    CpfCnpj: docTexto(cliente),
    EnderecoCompleto: enderecoClienteCompleto(cliente),
    EstadoCivil: cliente.estado_civil ?? "",
    Profissao: cliente.profissao ?? cliente.cat_profissao ?? "",
    Descricao: p.descricao ?? "",
    Rua: p.rua ?? "",
    Numero: p.numero ?? "",
    Complemento: p.complemento ?? "",
    Bairro: p.bairro ?? "",
    Cidade: p.cidade ?? "",
    Estado: p.estado ?? "",
    ValorProposta: `${numero(p.valor_proposta)} (${valorPorExtenso(Number(p.valor_proposta))})`,
    FormaPagamento: p.forma_pagamento ?? "",
    DataFechamento: dataCurta(p.data_fechamento),
    Creci: p.parceiros?.creci ?? ""
  };
}

// O imóvel pode ter mais de um proprietário cadastrado (ex.: herdeiros) —
// QualificacaoProprietario junta todos no mesmo parágrafo de qualificação
// (mesmo formato/função usada em Compra e Venda e Locação), enquanto o
// template ainda usa um loop nativo {{#Proprietarios}}...{{/Proprietarios}}
// só no bloco de assinatura (cada proprietário assina em uma linha). Quando
// há cônjuge, ele é cadastrado como mais um Cliente e adicionado à lista de
// proprietários do imóvel (não há mais um campo de cônjuge separado).
async function montarDadosAdmImovel(admImovelId: string): Promise<Record<string, unknown>> {
  const a = await prisma.adm_imoveis.findUnique({
    where: { id: admImovelId },
    include: {
      imoveis: {
        include: {
          imoveis_proprietarios: {
            orderBy: { ordem: "asc" },
            include: {
              clientes: { include: { bancos: true, cidades: true, estados: true } }
            }
          }
        }
      },
      lojas: true
    }
  });
  if (!a) throw new Error(`Administração "${admImovelId}" não encontrada.`);

  const proprietariosBrutos = a.imoveis.imoveis_proprietarios.map((v) => v.clientes);
  if (proprietariosBrutos.length === 0) {
    throw new Error(
      "O imóvel desta administração não tem nenhum proprietário cadastrado — adicione ao menos um antes de gerar o contrato."
    );
  }
  // Sócio-administrador (representante legal) de cada Pessoa Jurídica —
  // mesmo padrão de montarDadosTransacao (ver comentário completo lá).
  const proprietarios = await comSociosRepresentantes(proprietariosBrutos);
  // Dados bancários do repasse usam sempre o primeiro proprietário da lista.
  const primeiro = proprietarios[0];

  function enderecoCompleto(c: (typeof proprietarios)[number]): string {
    return [c.endereco, c.cidades?.nome, c.estados?.nome].filter((p): p is string => Boolean(p)).join(" - ");
  }

  return {
    QualificacaoProprietario: listaComE(qualificacoesComConjuge(proprietarios)),
    // Ainda usado pelo loop {{#Proprietarios}} do bloco de assinatura —
    // cada proprietário assina em uma linha própria.
    Proprietarios: proprietarios.map((c) => ({
      Nome: c.nome,
      Nacionalidade: ehPessoaJuridica(c) ? "" : c.sexo === "Mulher" ? "brasileira" : "brasileiro",
      Profissao: c.profissao ?? c.cat_profissao ?? "",
      EstadoCivil: c.estado_civil ?? "",
      Cpf: docTexto(c),
      Endereco: enderecoCompleto(c)
    })),
    ClienteProprietario: primeiro.nome,
    Banco: primeiro.bancos?.nome ?? "",
    Codigo: primeiro.bancos?.codigo ?? primeiro.codigo_banco ?? "",
    Agencia: primeiro.agencia ?? "",
    Conta: primeiro.conta ?? "",
    TipoPix: primeiro.tipo_pix ?? "",
    Pix: primeiro.pix ?? "",
    Imovel_Endereco: a.imoveis.endereco ?? "",
    Imovel_Matricula: a.imoveis.matricula ?? "",
    InscricaoFormatada: formatInscricao(a.imoveis.inscricao),
    Imovel_Descricao: a.imoveis.descricao ?? "",
    PorcHonorario: percentual(a.porc_honorario),
    TxAdm: percentual(a.tx_administracao),
    Loja: a.lojas.nome,
    // Mesmo padrão de data por extenso com dia em 2 dígitos usado nos
    // contratos de corretor, na linha de local/data perto da assinatura.
    DataAssinatura: dataPorExtensoComZero(a.data_assinatura ?? hojeComoDataCalendario()),
    // Usado só no rodapé ("Página X de Y — Identificado da administração
    // ..."), pra dar pra saber de qual administração é aquela página solta.
    IdAdmImovel: a.id_legado ?? a.id
  };
}

// entidadeId aqui é o id do parceiro (Corretor ou Corretor Estagiário), não
// de um registro de contratos_corretor: os dados de comissionamento (fee,
// %compra, %venda, dia do fee) já vivem direto na ficha do parceiro e são
// editados por lá, então a geração do contrato lê sempre o valor atual.
// Campos no formato exato usado nos dois templates reais (ver
// campos.ts e templates/contrato_associacao_corretor*.docx).
async function montarDadosContratoCorretor(parceiroId: string): Promise<Record<string, unknown>> {
  const p = await prisma.parceiros.findUnique({
    where: { id: parceiroId },
    include: { lojas: true }
  });
  if (!p) throw new Error(`Parceiro "${parceiroId}" não encontrado.`);

  return {
    Parceiro: p.nome,
    EstadoCivil: p.estado_civil ?? "",
    DataNascimento: dataCurta(p.data_nascimento),
    CPF: formatarCpf(p.cpf ?? ""),
    Creci: p.creci ?? "",
    Email: p.email ?? "",
    Telefone: formatTelefone(p.telefone),
    Endereco: p.endereco ?? "",
    Fee: p.fee != null ? numero(p.fee) : "",
    // Placeholders do template continuam PorcCompr/PorcVend (nome do
    // documento já publicado não muda) — só a fonte no banco foi renomeada
    // (16/08/2026) pra porc_proprietario/porc_interessado.
    PorcCompr: percentual(p.porc_proprietario),
    PorcVend: percentual(p.porc_interessado),
    DiaFee: p.dia_fee ?? "",
    Cidade: p.lojas?.cidade ?? "",
    Estado: p.lojas?.estado ?? "",
    // Só esse campo (linha de local/data perto da assinatura) usa data por
    // extenso com dia em 2 dígitos — os demais usos de Cidade/Estado nesses
    // templates (ex.: cláusula de foro) continuam normais.
    DataEntrada: dataPorExtensoComZero(p.data_entrada)
  };
}

// Termo de Entrega de Chaves — 18/08/2026: passou a receber a transação
// direto (`transacao_id`, escolhida em buscarRegistrosAction sem depender
// mais da tabela `chaves`, que nunca era escrita pelo app-web e deixava a
// maioria das locações de fora da busca). `data_entrega` vira a data de
// hoje (momento em que o termo é gerado/preenchido) — a tabela `chaves`
// antiga guardava uma data própria, mas como ela não é mais a fonte, usamos
// a data de geração mesmo.
async function montarDadosChaves(transacaoId: string): Promise<Record<string, unknown>> {
  const t = await prisma.transacoes.findUnique({
    where: { id: transacaoId },
    include: {
      clientes_transacoes_cliente_contraparte_idToclientes: true,
      imoveis: true,
      parceiros_transacoes_corretor_proprietario_idToparceiros: true,
      parceiros_transacoes_corretor_contraparte_idToparceiros: true
    }
  });
  if (!t) throw new Error(`Transação "${transacaoId}" não encontrada.`);

  const corretorResponsavel =
    t.parceiros_transacoes_corretor_contraparte_idToparceiros?.nome ??
    t.parceiros_transacoes_corretor_proprietario_idToparceiros?.nome ??
    "";

  return {
    transacao_tipo: t.tipo,
    imovel_endereco: t.imoveis?.endereco ?? "",
    recebedor_nome: t.clientes_transacoes_cliente_contraparte_idToclientes?.nome ?? "",
    corretor_responsavel: corretorResponsavel,
    data_entrega: dataCurta(new Date())
  };
}

async function montarDadosMovimentacao(
  tipoDocumento: "recibo_honorarios" | "repasse_administracao" | "repasse_primeira_locacao",
  movimentacaoId: string
): Promise<Record<string, unknown>> {
  const m = await prisma.movimentacoes.findUnique({
    where: { id: movimentacaoId },
    include: {
      parceiros: true,
      categorias_financeiras: true,
      transacoes: {
        include: {
          clientes_transacoes_cliente_idToclientes: true,
          clientes_transacoes_cliente_contraparte_idToclientes: true,
          imoveis: true
        }
      }
    }
  });
  if (!m) throw new Error(`Movimentação "${movimentacaoId}" não encontrada.`);

  const t = m.transacoes;

  if (tipoDocumento === "recibo_honorarios") {
    return {
      parceiro_nome: m.parceiros?.nome ?? "",
      transacao_referencia: t?.chave ?? t?.id ?? "",
      valor_honorario: numero(m.valor),
      valor_honorario_extenso: valorPorExtenso(Number(m.valor)),
      categoria: m.categorias_financeiras.nome,
      data_pagamento: dataCurta(m.data_pagamento ?? new Date())
    };
  }

  if (tipoDocumento === "repasse_administracao") {
    return {
      proprietario_nome: t?.clientes_transacoes_cliente_idToclientes.nome ?? "",
      imovel_endereco: t?.imoveis?.endereco ?? "",
      mes_referencia: mesReferencia(m.vencimento),
      valor_administracao: numero(t?.valor_administracao),
      valor_repasse: numero(m.valor),
      data_repasse: dataCurta(m.data_pagamento ?? new Date())
    };
  }

  return {
    proprietario_nome: t?.clientes_transacoes_cliente_idToclientes.nome ?? "",
    locatario_nome: t?.clientes_transacoes_cliente_contraparte_idToclientes.nome ?? "",
    imovel_endereco: t?.imoveis?.endereco ?? "",
    mes_referencia: mesReferencia(m.vencimento),
    valor_repasse: numero(m.valor),
    data_repasse: dataCurta(m.data_pagamento ?? new Date())
  };
}

// Contratos controlados (lib/contratos): as etapas separadas, para o fluxo poder retocar o .docx (faixa de minuta,
// linha de verificação) antes de converter para PDF e guardar.
export async function montarDadosContrato(tipoDocumento: "contrato_compra_venda" | "contrato_locacao_sem_administracao", transacaoId: string): Promise<Record<string, unknown>> {
  return montarDadosTransacao(tipoDocumento, transacaoId);
}

export async function preencherContrato(tipoDocumento: "contrato_compra_venda" | "contrato_locacao_sem_administracao", dados: Record<string, unknown>): Promise<Buffer> {
  return preencherTemplate(ARQUIVO_TEMPLATE[tipoDocumento], dados);
}

// Contrato de administração: mesmo fluxo controlado, gerado dentro da própria administração.
export async function montarDadosAdmDoc(admImovelId: string): Promise<Record<string, unknown>> {
  return montarDadosAdmImovel(admImovelId);
}
export async function preencherAdmDoc(dados: Record<string, unknown>): Promise<Buffer> {
  return preencherTemplate(ARQUIVO_TEMPLATE.contrato_administracao, dados);
}

// Ficha de captação e contrato de gestão também passam pelo fluxo controlado (edição, versões, assinatura).
export type TipoDocGestao = "ficha_captacao" | "contrato_gestao";
export async function montarDadosGestaoDoc(tipoDocumento: TipoDocGestao, gestaoId: string): Promise<Record<string, unknown>> {
  return montarDadosDoMerge(tipoDocumento, gestaoId);
}
export async function preencherGestaoDoc(tipoDocumento: TipoDocGestao, dados: Record<string, unknown>): Promise<Buffer> {
  return preencherTemplate(ARQUIVO_TEMPLATE[tipoDocumento], dados);
}

// Contrato de associação do corretor e do corretor estagiário também passam pelo fluxo controlado.
export type TipoDocAssociacao = "contrato_associacao_corretor" | "contrato_associacao_corretor_estagiario";
// Distrato do contrato de associação do corretor: o texto leva os dados do cadastro e os do contrato original.
export type ParametrosDistrato = {
  dataSaida: string; // AAAA-MM-DD
  contratoData: string; // AAAA-MM-DD, quando o contrato original foi assinado
  contratoClicksign: string; // número do documento na Clicksign (opcional)
  origem: "sistema" | "informado"; // o contrato original estava no sistema ou foi confirmado pelo administrativo
  confirmadoPor?: string;
};
export async function montarDadosDistratoAssociacao(parceiroId: string, params: ParametrosDistrato): Promise<Record<string, unknown>> {
  const base = await montarDadosContratoCorretor(parceiroId);
  const p = await prisma.parceiros.findUnique({ where: { id: parceiroId }, include: { lojas: true } });
  const estado = p?.lojas?.estado ?? "";
  const uf = Object.entries(UF_PARA_ESTADO).find(([, nome]) => nome.toLowerCase() === estado.toLowerCase())?.[0] ?? estado;
  const dia = (iso: string) => dataPorExtensoComZero(new Date(`${iso}T00:00:00Z`));
  return {
    Parceiro: base.Parceiro,
    EstadoCivil: base.EstadoCivil,
    CPF: base.CPF,
    Creci: base.Creci,
    Endereco: base.Endereco,
    Cidade: base.Cidade,
    Estado: base.Estado,
    UF: uf,
    ContratoData: dia(params.contratoData),
    ContratoClicksign: params.contratoClicksign.trim() ? ` (documento Clicksign nº ${params.contratoClicksign.trim()})` : "",
    DataSaida: dia(params.dataSaida),
    DataDocumento: dataPorExtensoComZero(hojeComoDataCalendario()),
    // guardado junto da versão: de onde vieram o contrato original e a data de saída (não entra no texto)
    Params: params
  };
}
export async function preencherDistratoAssociacao(modelo: string, dados: Record<string, unknown>): Promise<Buffer> {
  return preencherTemplate(`${modelo}.docx`, dados);
}

export async function montarDadosAssociacaoDoc(tipoDocumento: TipoDocAssociacao, parceiroId: string): Promise<Record<string, unknown>> {
  return montarDadosDoMerge(tipoDocumento, parceiroId);
}
export async function preencherAssociacaoDoc(tipoDocumento: TipoDocAssociacao, dados: Record<string, unknown>): Promise<Buffer> {
  return preencherTemplate(ARQUIVO_TEMPLATE[tipoDocumento], dados);
}

export async function converterSeConfigurado(docx: Buffer): Promise<{ buffer: Buffer; extensao: "pdf" | "docx" }> {
  return DOCUMENT_CONVERTER_URL ? converterParaPdf(docx) : { buffer: docx, extensao: "docx" };
}
