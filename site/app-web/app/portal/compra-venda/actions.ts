"use server";

import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePortalSession } from "@/lib/portal-auth";
import { logAlteracaoPortal } from "@/lib/auth";
import { valorEditavelParaDecimal, percentualParaDecimal, formatMoeda, formatData, hojeComoDataCalendario } from "@/lib/format";
import { registrarEJogarErro } from "@/lib/erros";
import { STATUS_COMPRA_VENDA_OPCOES, ANDAMENTO_COMPRA_VENDA_PADRAO } from "@/lib/transacoes/opcoes";
import { buscarGestaoPorImovel, buscarClientesPorParceiro, type ClienteBuscaResultado } from "@/lib/transacoes/buscas";
import { enviarEmail, type EmailAnexo } from "@/lib/email";
import { buscarClienteDuplicado, mensagemClienteDuplicado } from "@/lib/clientes/duplicidade";
import { validarCpfCnpj } from "@/lib/clientes/validacao";
import { montarEnderecoPF } from "@/lib/clientes/endereco";
import { gerarProximoIdCliente, criarClientesEmSequencia } from "@/lib/clientes/id-legado";
import { criarUploadAssinadoDocumento, criarLinkDownloadDocumento, baixarDocumentoPortal } from "@/lib/supabase-admin";

const EMAIL_DESTINO_PADRAO = "engimob@remax.com.br";

// Prepara um upload direto do navegador pro Supabase Storage — a Vercel tem
// um limite FIXO de 4,5MB por requisição de função (Server Action
// incluída), sem configuração que aumente isso. Documentos escaneados ou
// foto de celular estouram fácil. Por isso os documentos NÃO passam mais
// pela Server Action de cadastro: o navegador chama esta action só pra
// pedir uma URL de upload assinada (chamada minúscula, só o nome do
// arquivo), sobe o arquivo direto pro Supabase, e manda pra
// gerarCompraVendaAction só o caminho já salvo (texto pequeno).
export async function prepararUploadDocumentoAction(
  nomeArquivo: string
): Promise<{ ok: true; caminho: string; token: string } | { ok: false; erro: string }> {
  await requirePortalSession();
  try {
    const { caminho, token } = await criarUploadAssinadoDocumento(nomeArquivo);
    return { ok: true, caminho, token };
  } catch (erro) {
    return { ok: false, erro: erro instanceof Error ? erro.message : String(erro) };
  }
}

// Pedido pelo formulário ao escolher explicitamente "qual corretor
// representa o comprador" (ver comentário completo em
// lib/transacoes/buscas.ts#buscarClientesPorParceiro) — retorna os clientes
// desse corretor específico, sem redigir cpf/telefone/email.
export async function buscarClientesDoCorretorAction(parceiroId: string): Promise<ClienteBuscaResultado[]> {
  await requirePortalSession();
  if (!parceiroId) return [];
  return buscarClientesPorParceiro(parceiroId);
}

type DocumentoEnviado = { caminho: string; nomeOriginal: string };

function parseDocumentos(formData: FormData): DocumentoEnviado[] {
  const bruto = texto(formData, "documentosJson");
  if (!bruto) return [];
  try {
    const lista = JSON.parse(bruto);
    if (!Array.isArray(lista)) return [];
    return lista
      .map((d) => ({
        caminho: String(d?.caminho ?? "").trim(),
        nomeOriginal: String(d?.nomeOriginal ?? "").trim() || "documento"
      }))
      .filter((d) => d.caminho.length > 0);
  } catch {
    return [];
  }
}

// Gera um link de download (7 dias) pra cada documento já enviado — vai no
// corpo do email pro administrativo em vez de anexo de verdade. Além de
// contornar o mesmo limite da Vercel do lado de fora (o corpo do email
// também tem limite no Gmail), o link nem exige que o email chegue rápido:
// o arquivo já está salvo desde o upload, o email é só o aviso.
async function montarLinksDocumentos(documentos: DocumentoEnviado[]): Promise<string> {
  if (documentos.length === 0) {
    return "<p>Nenhum documento foi anexado no cadastro — cobrar do corretor se precisar.</p>";
  }
  const links = await Promise.all(
    documentos.map(async (d) => {
      const url = await criarLinkDownloadDocumento(d.caminho);
      return url ? `<li><a href="${url}">${d.nomeOriginal}</a></li>` : `<li>${d.nomeOriginal} (link indisponível)</li>`;
    })
  );
  return `<p>${documentos.length} documento(s) anexado(s) — link válido por 7 dias:</p><ul>${links.join("")}</ul>`;
}

// Limite de orçamento pros anexos de verdade no email: o Gmail aceita até
// 25MB por mensagem, mas o base64 usado pra anexar infla o tamanho em ~33%
// — por isso o orçamento aqui é bem mais conservador (18MB de bytes crus
// vira ~24MB codificado, com folga pro resto do email). Documento que não
// couber no orçamento não trava o envio: só fica de fora do anexo (o link
// de download continua indo no corpo do email do mesmo jeito).
// Ver comentário completo em app/portal/locacao/actions.ts (achado de
// 08/09/2026): 18 MB de anexo estourava o Gmail / o socketTimeout do SMTP na
// função serverless e o e-mail falhava silenciosamente. 7 MB sobe rápido; o
// que passar disso vai só como link assinado de 7 dias no corpo.
const ORCAMENTO_ANEXOS_BYTES = 7 * 1024 * 1024;

// Baixa os documentos já enviados pelo corretor (do Supabase Storage) e
// devolve prontos como anexo de verdade do email — é isso que faltava: até
// aqui só ia o link no corpo, então o PDF nunca chegava anexado de fato pro
// administrativo abrir direto do cliente de email.
async function montarAnexosDocumentos(documentos: DocumentoEnviado[]): Promise<EmailAnexo[]> {
  const anexos: EmailAnexo[] = [];
  let usado = 0;
  for (const d of documentos) {
    const conteudo = await baixarDocumentoPortal(d.caminho);
    if (!conteudo) continue; // falhou o download — o link no corpo do email cobre esse caso.
    if (usado + conteudo.length > ORCAMENTO_ANEXOS_BYTES) continue; // não coube no orçamento — só o link mesmo.
    anexos.push({ filename: d.nomeOriginal, content: conteudo });
    usado += conteudo.length;
  }
  return anexos;
}

function texto(formData: FormData, campo: string): string | null {
  const v = formData.get(campo);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

function digitos(valor: string | null): string | null {
  if (!valor) return null;
  const d = valor.replace(/\D/g, "");
  return d.length > 0 ? d : null;
}

function booleano(formData: FormData, campo: string): boolean {
  return formData.get(campo) === "on" || formData.get(campo) === "true";
}

function data(formData: FormData, campo: string): Date | null {
  const t = texto(formData, campo);
  if (t === null) return null;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

function inteiro(formData: FormData, campo: string): number | null {
  const t = texto(formData, campo);
  if (t === null) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

// Um cliente do formulário — comprador ou vendedor(proprietário do imóvel
// novo) — ou já cadastrado (clienteId presente, reaproveitado sem edição),
// ou novo (digitado na hora). Mesmo padrão do Contrato de Administração
// (app/portal/administracao/actions.ts#parseClientes).
type ClienteDigitado = {
  clienteId?: string;
  tipoCliente: string;
  nome: string;
  rg: string;
  expedicao: string;
  cpfCnpj: string;
  sexo: string;
  dataNascimento: string;
  endereco: string;
  cep: string;
  rua: string;
  nPredial: string;
  complemento: string;
  bairro: string;
  estadoId: string;
  cidadeId: string;
  nomeMae: string;
  nomePai: string;
  nacionalidade: string;
  estadoCivil: string;
  uniaoEstavel: string;
  profissao: string;
  catProfissao: string;
  tipoServidor: string;
  rendaBruta: string;
  email: string;
  telefone: string;
  bancoId: string;
  codigoBanco: string;
  agencia: string;
  conta: string;
  tipoConta: string;
  tipoPix: string;
  pix: string;
};

function parseClientes(formData: FormData, campo: string): ClienteDigitado[] {
  const bruto = texto(formData, campo);
  if (!bruto) return [];
  try {
    const lista = JSON.parse(bruto);
    if (!Array.isArray(lista)) return [];
    return lista
      .map((c) => ({
        clienteId: typeof c?.clienteId === "string" && c.clienteId.length > 0 ? c.clienteId : undefined,
        tipoCliente: String(c?.tipoCliente ?? "").trim(),
        nome: String(c?.nome ?? "").trim(),
        rg: String(c?.rg ?? "").trim(),
        expedicao: String(c?.expedicao ?? "").trim(),
        cpfCnpj: String(c?.cpfCnpj ?? "").trim(),
        sexo: String(c?.sexo ?? "").trim(),
        dataNascimento: String(c?.dataNascimento ?? "").trim(),
        endereco: String(c?.endereco ?? "").trim(),
        cep: String(c?.cep ?? "").trim(),
        rua: String(c?.rua ?? "").trim(),
        nPredial: String(c?.nPredial ?? "").trim(),
        complemento: String(c?.complemento ?? "").trim(),
        bairro: String(c?.bairro ?? "").trim(),
        estadoId: String(c?.estadoId ?? "").trim(),
        cidadeId: String(c?.cidadeId ?? "").trim(),
        nomeMae: String(c?.nomeMae ?? "").trim(),
        nomePai: String(c?.nomePai ?? "").trim(),
        nacionalidade: String(c?.nacionalidade ?? "").trim(),
        estadoCivil: String(c?.estadoCivil ?? "").trim(),
        uniaoEstavel: String(c?.uniaoEstavel ?? "").trim(),
        profissao: String(c?.profissao ?? "").trim(),
        catProfissao: String(c?.catProfissao ?? "").trim(),
        tipoServidor: String(c?.tipoServidor ?? "").trim(),
        rendaBruta: String(c?.rendaBruta ?? "").trim(),
        email: String(c?.email ?? "").trim(),
        telefone: String(c?.telefone ?? "").trim(),
        bancoId: String(c?.bancoId ?? "").trim(),
        codigoBanco: String(c?.codigoBanco ?? "").trim(),
        agencia: String(c?.agencia ?? "").trim(),
        conta: String(c?.conta ?? "").trim(),
        tipoConta: String(c?.tipoConta ?? "").trim(),
        tipoPix: String(c?.tipoPix ?? "").trim(),
        pix: String(c?.pix ?? "").trim()
      }))
      .filter((c) => c.clienteId || c.nome.length > 0);
  } catch {
    return [];
  }
}

// Valida CPF/CNPJ (dígito verificador) de todos os clientes novos do
// formulário antes de criar qualquer um — mesma validação da Central de
// Clientes do admin (lib/clientes/validacao.ts), aplicada aqui no portal.
function validarDocumentos(clientesNovos: ClienteDigitado[]): string | null {
  for (const c of clientesNovos) {
    if (!c.cpfCnpj) continue;
    const erro = validarCpfCnpj(c.cpfCnpj);
    if (erro) return `${c.nome || "Cliente"}: ${erro}`;
  }
  return null;
}

// Tipo de cliente, Nome, CPF/CNPJ, Sexo (PF) e Telefone obrigatórios em todo
// cliente novo (pedido do usuário, 09/08/2026 — "alinhamento do cadastro de
// cliente em todos os pontos de entrada"). Ver mesmo comentário em
// app/portal/gestao/actions.ts.
function validarCamposObrigatorios(clientesNovos: ClienteDigitado[]): string | null {
  for (const c of clientesNovos) {
    if (!c.tipoCliente) return `${c.nome || "Cliente"}: tipo de cliente é obrigatório.`;
    if (!c.cpfCnpj) return `${c.nome}: ${c.tipoCliente === "Pessoa Jurídica" ? "CNPJ" : "CPF"} é obrigatório.`;
    if (c.tipoCliente !== "Pessoa Jurídica" && !c.sexo) return `${c.nome}: sexo é obrigatório.`;
    if (!c.telefone) return `${c.nome}: telefone é obrigatório.`;
  }
  return null;
}

// "" (não perguntado) vira NULL, "true"/"false" viram booleano de verdade —
// usado no campo uniao_estavel (só existe quando estado_civil pede).
function booleanoTri(v: string): boolean | null {
  if (v === "true") return true;
  if (v === "false") return false;
  return null;
}

async function criarCliente(c: ClienteDigitado, parceiroId: string) {
  const doc = digitos(c.cpfCnpj);
  // tipoCliente é sempre perguntado no formulário agora — o comprimento do
  // documento só entra como reforço pra cadastros antigos/rascunhos sem o
  // campo preenchido.
  const ehCnpj = c.tipoCliente === "Pessoa Jurídica" || (!c.tipoCliente && (doc?.length ?? 0) === 14);

  // Endereço estruturado vale pros dois tipos agora — PF ("Endereço") e PJ
  // ("Sede"), mesmo padrão do cadastro de Clientes do admin (19/08/2026,
  // antes PJ usava só texto livre solto em `endereco`).
  const endereco = await montarEnderecoPF({
    rua: c.rua || null,
    nPredial: c.nPredial || null,
    complemento: c.complemento || null,
    bairro: c.bairro || null,
    cidadeId: c.cidadeId || null,
    estadoId: c.estadoId || null
  });
  const dataNasc = c.dataNascimento ? new Date(c.dataNascimento) : null;

  return prisma.clientes.create({
    data: {
      nome: c.nome,
      id_legado: await gerarProximoIdCliente(),
      tipo_cliente: ehCnpj ? "Pessoa Jurídica" : "Pessoa Física",
      rg: !ehCnpj ? c.rg || null : null,
      expedicao: !ehCnpj ? c.expedicao || null : null,
      cpf: !ehCnpj ? doc : null,
      cnpj: ehCnpj ? doc : null,
      sexo: !ehCnpj ? c.sexo || null : null,
      data_nascimento: !ehCnpj && dataNasc && !Number.isNaN(dataNasc.getTime()) ? dataNasc : null,
      nome_mae: !ehCnpj ? c.nomeMae || null : null,
      nome_pai: !ehCnpj ? c.nomePai || null : null,
      cep: digitos(c.cep),
      rua: c.rua || null,
      n_predial: c.nPredial || null,
      complemento: c.complemento || null,
      bairro: c.bairro || null,
      estado_id: c.estadoId || null,
      cidade_id: c.cidadeId || null,
      endereco,
      nacionalidade: c.nacionalidade || null,
      estado_civil: !ehCnpj ? c.estadoCivil || null : null,
      uniao_estavel: !ehCnpj ? booleanoTri(c.uniaoEstavel) : null,
      profissao: !ehCnpj ? c.profissao || null : null,
      cat_profissao: !ehCnpj ? c.catProfissao || null : null,
      tipo_servidor: !ehCnpj ? c.tipoServidor || null : null,
      renda_bruta: !ehCnpj && c.rendaBruta ? valorEditavelParaDecimal(c.rendaBruta) : null,
      email: c.email || null,
      telefone: digitos(c.telefone),
      banco_id: c.bancoId || null,
      codigo_banco: c.codigoBanco || null,
      agencia: c.agencia || null,
      conta: c.conta || null,
      tipo_conta: c.tipoConta || null,
      tipo_pix: c.tipoPix || null,
      pix: c.pix || null,
      parceiro_id: parceiroId
    }
  });
}

// Mesmo esquema de numeração do admin (CV-0001, CV-0002...) — as duas
// origens (admin e portal) escrevem na mesma tabela transacoes, então o
// próximo número sempre olha pra todos os registros com esse prefixo, não só
// os criados por aqui.
// Achado da revisão de 01/08/2026 (erro "An unexpected response was received
// from the server." no cadastro de Compra e Venda): esta função buscava
// TODAS as transações "CV-" já cadastradas (uma por uma, pra achar o maior
// número em JavaScript) — fica mais lento a cada nova transação, porque
// toda vez precisa trazer o histórico inteiro do banco pro servidor só pra
// descobrir um número. Isso vira o próprio banco (Postgres já sabe fazer
// esse MAX direto, sem trazer as linhas todas), e foi um dos pontos que
// contribuía pro cadastro mais pesado (cliente+vendedor+imóvel novos, com
// anexo) demorar demais. O filtro duplo (LIKE + regex) garante que só
// entram no cálculo os id_legado no formato esperado ("CV-" seguido só de
// dígitos) — um registro antigo fora do padrão não trava a consulta com
// erro de conversão, só fica de fora do cálculo (mesmo comportamento de
// antes, que ignorava silenciosamente qualquer coisa não numérica).
async function gerarProximoIdCV(): Promise<string> {
  const resultado = await prisma.$queryRaw<{ maior: number | null }[]>`
    SELECT MAX(CAST(SUBSTRING(id_legado FROM 4) AS INTEGER)) AS maior
    FROM transacoes
    WHERE id_legado LIKE 'CV-%' AND id_legado ~ '^CV-[0-9]+$'
  `;
  const maior = Number(resultado[0]?.maior ?? 0);
  return `CV-${String(maior + 1).padStart(4, "0")}`;
}

async function sincronizarCondicoesPagamento(transacaoId: string, formData: FormData) {
  const bruto = texto(formData, "condicoes_pagamento_json");
  let lista: Array<Record<string, unknown>> = [];
  if (bruto) {
    try {
      const parsed = JSON.parse(bruto);
      if (Array.isArray(parsed)) lista = parsed;
    } catch {
      lista = [];
    }
  }

  const linhas = lista
    .map((c) => {
      const valor = valorEditavelParaDecimal(String(c.valor ?? "").trim());
      const parcelasTxt = String(c.parcelas ?? "").trim();
      const parcelasNum = parcelasTxt ? Number(parcelasTxt) : NaN;
      const dataTxt = String(c.data_pagamento ?? "").trim();
      const dataPagamento = dataTxt ? new Date(dataTxt) : null;
      // Comissionamento vinculado a este pagamento — o corretor pode marcar
      // aqui quando o honorário é devido (mesmo campo que o admin usa em
      // app/transacoes/actions.ts). Desconto fica só a cargo do admin. O
      // formulário manda porc_comissao como texto digitado ("50" = 50%) —
      // percentualParaDecimal converte pra fração (0.5) igual porc_honorario.
      const geraComissao = c.gera_comissao === true || c.gera_comissao === "true";
      const porcComissao = geraComissao ? percentualParaDecimal(String(c.porc_comissao ?? "").trim()) : null;
      return {
        tipo: String(c.tipo ?? "").trim() || null,
        valor,
        forma_pagamento: String(c.forma_pagamento ?? "").trim() || null,
        parcelas: Number.isFinite(parcelasNum) ? Math.trunc(parcelasNum) : null,
        momento: String(c.momento ?? "").trim() || null,
        data_pagamento: dataPagamento && !Number.isNaN(dataPagamento.getTime()) ? dataPagamento : null,
        descricao: String(c.descricao ?? "").trim() || null,
        gera_comissao: geraComissao,
        porc_comissao: porcComissao
      };
    })
    .filter((c): c is typeof c & { valor: number } => c.valor !== null);

  if (linhas.length > 0) {
    await prisma.condicoes_pagamento.createMany({
      data: linhas.map((c) => ({ transacao_id: transacaoId, ...c }))
    });
  }
}

// Gera a "Elaboração de Contrato de Compra e Venda" a partir do portal do
// corretor. Diferente do Contrato de Gestão e da Proposta, aqui não gera
// nenhum documento — só cadastra a transação de verdade (status sempre
// "Elaboração do Contrato de Compra e Venda"), pra o ADM assumir dali pra
// frente (inclusive a divisão do comissionamento entre os corretores, que
// não é preenchida por aqui).
//
// Cliente(s) comprador(es) e — quando o imóvel ainda não existe no sistema —
// o(s) vendedor(es) podem ser cadastrados na hora, com a mesma checagem de
// duplicidade e o mesmo padrão de "reaproveita se já tem clienteId, cria se
// for novo" usado no Contrato de Administração
// (app/portal/administracao/actions.ts).
//
// Se o imóvel escolhido já tem uma Gestão cadastrada, vincula automático
// (gestao_id) e lança uma atividade no quadro dela — sem mudar a coluna do
// Kanban, isso continua manual, o ADM decide quando mover. Se não tiver
// Gestão e não for "compra sem gestão", guarda os dados que o corretor
// souber digitar (historico_gestao_*) só pra comparação — não cria Gestão
// nenhuma.
// Recusas e falhas do envio ficam em Configurações > Erros de cadastro (antes só apareciam na tela do corretor).
async function registrarRecusa(parceiroId: string, mensagem: string, entidadeId?: string, acao = "envio_compra_venda_recusado") {
  await prisma.logs_erro
    .create({ data: { parceiro_id: parceiroId, entidade_tipo: "transacoes", entidade_id: entidadeId ?? null, acao, mensagem: mensagem.slice(0, 1000) } })
    .catch(() => undefined);
}

export async function gerarCompraVendaAction(formData: FormData): Promise<{ ok: true; idLegado: string | null; incompleto?: boolean } | { ok: false; erro: string }> {
  const session = await requirePortalSession();
  const r = await cadastrarCompraVenda(formData);
  if (!r.ok) await registrarRecusa(session.parceiroId, r.erro);
  return r;
}

// Falhas que acontecem no navegador (documento que não sobe, conexão que cai no meio do envio).
export async function registrarFalhaEnvioCompraVendaAction(mensagem: string): Promise<void> {
  const session = await requirePortalSession();
  await registrarRecusa(session.parceiroId, String(mensagem), undefined, "envio_compra_venda_falhou_no_navegador");
}

async function cadastrarCompraVenda(
  formData: FormData
): Promise<{ ok: true; idLegado: string | null; incompleto?: boolean } | { ok: false; erro: string }> {
  const session = await requirePortalSession();

  try {
    const lojaId = texto(formData, "loja_id");
    const imovelIdExistente = texto(formData, "imovel_id");
    const compraSemGestao = booleano(formData, "compra_sem_gestao");

    const compradoresForm = parseClientes(formData, "compradoresJson");
    if (!lojaId) {
      return { ok: false, erro: "Selecione a loja." };
    }
    if (compradoresForm.length === 0) {
      return { ok: false, erro: "Adicione ao menos um cliente comprador." };
    }

    // Vendedor(es) é sempre pedido do formulário agora, imóvel novo ou já
    // existente — antes, pra imóvel já cadastrado, o vendedor vinha só do
    // primeiro imoveis_proprietarios registrado nele, e se o imóvel não
    // tivesse proprietário nenhum (import antigo, cadastro incompleto etc.)
    // o cadastro travava sem nenhum jeito de corrigir ali mesmo — o corretor
    // via um erro genérico e perdia tudo que tinha digitado. Agora o
    // formulário sempre manda vendedoresJson (pré-preenchido com o(s)
    // proprietário(s) já cadastrado(s), editável), e esse valor é usado tanto
    // pra achar o vendedor principal quanto pra sincronizar
    // imoveis_proprietarios (ver mais abaixo).
    const vendedoresForm = parseClientes(formData, "vendedoresJson");
    if (vendedoresForm.length === 0) {
      return { ok: false, erro: "Adicione ao menos um vendedor (proprietário) do imóvel." };
    }

    const porcHonorarioTxt = texto(formData, "porc_honorario");
    const porcHonorario = porcHonorarioTxt ? percentualParaDecimal(porcHonorarioTxt) ?? 0 : 0;
    if (!(porcHonorario > 0)) {
      return { ok: false, erro: "Informe o Honorário total (%) — sem ele o sistema não calcula os honorários nem o rateio." };
    }
    if (porcHonorario > 1) {
      return { ok: false, erro: "O Honorário total (%) não pode passar de 100% — esse campo é em porcentagem, não em reais." };
    }

    let tipoImovelNovo: string | null = null;
    let cepNovo: string | null = null;
    let ruaNovo: string | null = null;
    let nPredialNovo: string | null = null;
    let complementoNovo: string | null = null;
    let bairroNovo: string | null = null;
    let cidadeIdNovo: string | null = null;
    let estadoIdNovo: string | null = null;
    let matriculaNovo: string | null = null;
    let inscricaoNovo: string | null = null;

    if (!imovelIdExistente) {
      tipoImovelNovo = texto(formData, "tipo_imovel");
      ruaNovo = texto(formData, "rua");
      if (!tipoImovelNovo || !ruaNovo) {
        return { ok: false, erro: "Preencha ao menos o tipo do imóvel e a rua do imóvel novo." };
      }
      cepNovo = digitos(texto(formData, "cep"));
      nPredialNovo = texto(formData, "n_predial");
      complementoNovo = texto(formData, "complemento");
      bairroNovo = texto(formData, "bairro");
      cidadeIdNovo = texto(formData, "cidade_id");
      estadoIdNovo = texto(formData, "estado_id");
      matriculaNovo = texto(formData, "matricula");
      inscricaoNovo = texto(formData, "inscricao");
    }

    // Confere se os clienteId enviados (comprador ou vendedor) realmente
    // existem — o formulário só oferece IDs vindos de uma busca real, mas
    // não custa nada confirmar antes de gravar qualquer coisa.
    const idsExistentes = [...compradoresForm, ...vendedoresForm]
      .map((c) => c.clienteId)
      .filter((id): id is string => Boolean(id));
    const clientesExistentes =
      idsExistentes.length > 0
        ? await prisma.clientes.findMany({ where: { id: { in: idsExistentes } } })
        : [];
    const clientesExistentesPorId = new Map(clientesExistentes.map((c) => [c.id, c]));
    for (const id of idsExistentes) {
      if (!clientesExistentesPorId.has(id)) {
        return { ok: false, erro: "Um dos clientes selecionados não foi encontrado — atualize a página e tente de novo." };
      }
    }

    // Antes de criar qualquer cliente novo (comprador ou vendedor), confere
    // se já não existe um cadastro igual (mesmo nome ou mesmo CPF/CNPJ) —
    // evita duplicar cliente que outro corretor já cadastrou. Só o
    // administrativo decide se transfere o cliente existente.
    const todosNovos = [...compradoresForm, ...vendedoresForm].filter((c) => !c.clienteId);

    const erroObrigatorio = validarCamposObrigatorios(todosNovos);
    if (erroObrigatorio) return { ok: false, erro: erroObrigatorio };

    const erroDocumento = validarDocumentos(todosNovos);
    if (erroDocumento) return { ok: false, erro: erroDocumento };

    for (const c of todosNovos) {
      const duplicado = await buscarClienteDuplicado({ nome: c.nome, cpfCnpj: c.cpfCnpj, ignorarIds: idsExistentes });
      if (duplicado) {
        return { ok: false, erro: mensagemClienteDuplicado(duplicado, session.parceiroId) };
      }
    }

    // Corretor do comprador/vendedor — lido aqui em cima (não só lá embaixo
    // na criação da transação) porque também decide de quem é o cliente
    // NOVO que for cadastrado agora: pedido do usuário em 06/08/2026 — "se
    // meu cliente entrar eu preciso entrar também" — o comprador precisa
    // ficar vinculado ao corretor que o representa (escolhido no formulário),
    // não sempre a quem está cadastrando a transação. Vendedor segue o
    // mesmo raciocínio com corretor_proprietario_id (na prática quase
    // sempre é o próprio cadastrante, mas usa o campo do formulário do
    // mesmo jeito, por consistência).
    const corretorProprietarioIdForm = texto(formData, "corretor_proprietario_id") || session.parceiroId;
    const corretorContraparteIdForm = texto(formData, "corretor_contraparte_id") || session.parceiroId;

    // Em sequência, não em paralelo — evita duas criações calculando o
    // mesmo próximo CL-0000 ao mesmo tempo (ver comentário em
    // lib/clientes/id-legado.ts#criarClientesEmSequencia).
    const compradoresCriados = await criarClientesEmSequencia(
      compradoresForm.filter((c) => !c.clienteId),
      (c) => criarCliente(c, corretorContraparteIdForm)
    ).catch((erro) => registrarEJogarErro({ entidadeTipo: "clientes", acao: "criar_comprador_via_portal", erro }));

    const vendedoresCriados = await criarClientesEmSequencia(
      vendedoresForm.filter((c) => !c.clienteId),
      (c) => criarCliente(c, corretorProprietarioIdForm)
    ).catch((erro) => registrarEJogarErro({ entidadeTipo: "clientes", acao: "criar_vendedor_via_portal", erro }));

    // Remonta as listas na mesma ordem em que apareceram no formulário
    // (mistura existentes reaproveitados + recém-criados).
    function remontar(lista: ClienteDigitado[], criados: typeof compradoresCriados) {
      let proximoNovo = 0;
      return lista.map((c) => {
        if (c.clienteId) return clientesExistentesPorId.get(c.clienteId)!;
        const criado = criados[proximoNovo];
        proximoNovo += 1;
        return criado;
      });
    }

    const compradoresResultado = remontar(compradoresForm, compradoresCriados);
    const compradorIds = compradoresResultado.map((c) => c.id);

    const vendedoresResultado = remontar(vendedoresForm, vendedoresCriados);
    const vendedorPrincipalId = vendedoresResultado[0].id;

    let imovelId: string;

    if (imovelIdExistente) {
      imovelId = imovelIdExistente;
      // Sincroniza imoveis_proprietarios com o(s) vendedor(es) informado(s)
      // agora — cobre tanto o caso normal (lista igual à que já existia,
      // recriada sem efeito prático) quanto o caso que travava antes: imóvel
      // já cadastrado mas sem nenhum proprietário vinculado. Mesmo padrão de
      // deleteMany+createMany usado em avaliacoes_clientes (co-titulares).
      await prisma.$transaction([
        prisma.imoveis_proprietarios.deleteMany({ where: { imovel_id: imovelId } }),
        prisma.imoveis_proprietarios.createMany({
          data: vendedoresResultado.map((c, ordem) => ({ imovel_id: imovelId, cliente_id: c.id, ordem }))
        })
      ]).catch((erro) =>
        registrarEJogarErro({ entidadeTipo: "imoveis_proprietarios", acao: "sincronizar_via_portal_compra_venda", erro })
      );
    } else {
      const [cidade, estado] = await Promise.all([
        cidadeIdNovo ? prisma.cidades.findUnique({ where: { id: cidadeIdNovo } }) : Promise.resolve(null),
        estadoIdNovo ? prisma.estados.findUnique({ where: { id: estadoIdNovo } }) : Promise.resolve(null)
      ]);
      const enderecoCompletoNovo = [
        [ruaNovo, nPredialNovo].filter(Boolean).join(", ") || null,
        complementoNovo,
        bairroNovo,
        cidade?.nome ?? null,
        estado?.nome ?? null
      ]
        .filter((p): p is string => Boolean(p))
        .join(" - ");

      const novoImovel = await prisma.imoveis
        .create({
          data: {
            tipo_imovel: tipoImovelNovo!,
            cep: cepNovo,
            rua: ruaNovo!,
            n_predial: nPredialNovo,
            complemento: complementoNovo,
            bairro: bairroNovo,
            cidade_id: cidadeIdNovo,
            estado_id: estadoIdNovo,
            endereco: enderecoCompletoNovo || null,
            matricula: matriculaNovo,
            inscricao: inscricaoNovo,
            parceiro_id: session.parceiroId,
            imoveis_proprietarios: {
              create: vendedoresResultado.map((c, ordem) => ({ cliente_id: c.id, ordem }))
            }
          }
        })
        .catch((erro) => registrarEJogarErro({ entidadeTipo: "imoveis", acao: "criar_via_portal_compra_venda", erro }));

      imovelId = novoImovel.id;
    }

    // Vínculo com a Gestão — reconfere no servidor (não confia só no que
    // veio do formulário) qual é a gestão ativa desse imóvel agora. Imóvel
    // recém-criado nunca tem gestão ainda, então isso só encontra algo
    // quando o imóvel já existia.
    let gestaoId: string | null = null;
    let historicoData: Date | null = null;
    let historicoPrazoMeses: number | null = null;
    let historicoValor: number | null = null;

    if (!compraSemGestao) {
      const gestaoExistente = await buscarGestaoPorImovel(imovelId);
      if (gestaoExistente) {
        gestaoId = gestaoExistente.id;
      } else {
        historicoData = data(formData, "historico_gestao_data_assinatura");
        historicoPrazoMeses = inteiro(formData, "historico_gestao_prazo_meses");
        const historicoValorTxt = texto(formData, "historico_gestao_valor");
        historicoValor = historicoValorTxt ? valorEditavelParaDecimal(historicoValorTxt) : null;
      }
    }

    const valorTransacaoTxt = texto(formData, "valor_transacao");
    const valorTransacao = valorTransacaoTxt ? valorEditavelParaDecimal(valorTransacaoTxt) ?? 0 : 0;
    // Data do cadastro: sempre "hoje" (Porto Velho), gravada pelo servidor —
    // o corretor não digita nem escolhe. A Data de assinatura NÃO nasce aqui:
    // só o administrativo preenche, depois que o contrato é assinado.
    const dataCadastro = hojeComoDataCalendario();
    const chave = texto(formData, "chave");

    const temParceria = booleano(formData, "tem_parceria");
    const parceiroExternoId = texto(formData, "parceiro_externo_id");
    const porcParceriaTxt = texto(formData, "porc_parceria");
    const porcParceria = temParceria && porcParceriaTxt ? percentualParaDecimal(porcParceriaTxt) : null;

    const idLegado = await gerarProximoIdCV();

    // % de cada corretor vem do cadastro dele (porc_proprietario/
    // porc_interessado em parceiros), nunca do formulário — pedido do
    // usuário (16/08/2026): "quero que todos os cadastrados que tenha parte
    // de comissionamento quando for definir os corretores já venha
    // automaticamente a porcentagem do corretor pré-definida... o corretor
    // não vai poder editar a porcentagem, somente o administrativo quando
    // abrir a transação". O portal nunca expôs esse campo (só o admin edita
    // em /transacoes/[id]), então isso só preenche o valor certo desde a
    // criação em vez de deixar 0 até o admin corrigir na mão.
    const [corretorProprietarioComissao, corretorContraparteComissao] = await Promise.all([
      prisma.parceiros.findUnique({ where: { id: corretorProprietarioIdForm }, select: { porc_proprietario: true } }),
      prisma.parceiros.findUnique({ where: { id: corretorContraparteIdForm }, select: { porc_interessado: true } })
    ]);

    const novo = await prisma.transacoes
      .create({
        data: {
          tipo: "Compra e Venda",
          id_legado: idLegado,
          loja_id: lojaId,
          imovel_id: imovelId,
          cliente_id: vendedorPrincipalId,
          cliente_contraparte_id: compradorIds[0],
          status: STATUS_COMPRA_VENDA_OPCOES[0],
          // Andamento (etapa do processo — Elaboração/Conferência/.../
          // Conclusão, ver lib/transacoes/opcoes.ts) começa sempre em
          // "Elaboração" pra negócio novo — só o administrativo altera
          // depois, o portal do corretor nunca oferece esse controle.
          andamento: ANDAMENTO_COMPRA_VENDA_PADRAO,
          data_cadastro: dataCadastro,
          valor_transacao: valorTransacao,
          chave,
          porc_honorario: porcHonorario,
          tem_parceria: temParceria,
          porc_parceria: porcParceria,
          parceiro_externo_id: temParceria ? parceiroExternoId : null,
          corretor_proprietario_id: corretorProprietarioIdForm,
          corretor_contraparte_id: corretorContraparteIdForm,
          porc_corretor_proprietario: Number(corretorProprietarioComissao?.porc_proprietario ?? 0),
          porc_corretor_contraparte: Number(corretorContraparteComissao?.porc_interessado ?? 0),
          // % da imobiliária = o que sobra depois dos dois corretores (mesma regra do
          // formulário do admin) — sem isso ficava 0 e o contrato saía sem a conta/valor da imobiliária.
          porc_imobiliaria: Math.max(
            0,
            1 - Number(corretorProprietarioComissao?.porc_proprietario ?? 0) - Number(corretorContraparteComissao?.porc_interessado ?? 0)
          ),
          gestao_id: gestaoId,
          compra_sem_gestao: compraSemGestao,
          historico_gestao_data_assinatura: historicoData,
          historico_gestao_prazo_meses: historicoPrazoMeses,
          historico_gestao_valor: historicoValor,
          criado_no_portal: true
        }
      })
      .catch((erro) => registrarEJogarErro({ entidadeTipo: "transacoes", acao: "criar_via_portal", erro }));

    // A venda já existe: daqui em diante nada pode devolver erro ao corretor, senão ele envia de novo e duplica.
    let incompleto = false;
    try {
      await prisma.transacoes_contrapartes.createMany({
        data: compradorIds.map((clienteId, ordem) => ({ transacao_id: novo.id, cliente_id: clienteId, ordem }))
      });

      await sincronizarCondicoesPagamento(novo.id, formData);

      // Atividade no quadro de atividades da Gestão — só quando a transação
      // ficou vinculada a uma. A coluna/Kanban da Gestão não muda sozinha.
      if (gestaoId) {
        await prisma.gestao_atividades.create({
          data: {
            gestao_id: gestaoId,
            tipo: "compra_venda_iniciada",
            titulo: `Elaboração de Contrato de Compra e Venda iniciada (${idLegado})`,
            data: dataCadastro,
            feito: false
          }
        });
      }
    } catch (erro) {
      incompleto = true;
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      await registrarRecusa(session.parceiroId, `${idLegado} foi criada, mas parte dos dados não foi gravada (compradores, pagamento ou atividade). Confira a transação. ${detalhe}`, novo.id, "compra_venda_incompleta");
    }

    await logAlteracaoPortal({
      parceiroId: session.parceiroId,
      entidadeTipo: "transacoes",
      entidadeId: novo.id,
      acao: "gerar_compra_venda",
      dadosDepois: { id_legado: novo.id_legado, imovel_id: imovelId, compradores: compradorIds, gestao_id: gestaoId }
    }).catch(() => undefined);

    // Email pro administrativo — resumo da transação + a documentação que o
    // corretor já tiver anexado, como anexo de verdade (não só link — ver
    // montarAnexosDocumentos) sempre que couber no orçamento de tamanho; o
    // link continua indo no corpo do email também, como reforço.
    //
    // Achado da revisão de 01/08/2026 (erro "An unexpected response was
    // received from the server." no cadastro, principalmente "do zero":
    // cliente+vendedor+imóvel novos, com anexo): baixar cada documento do
    // Storage (um de cada vez) e depois mandar pelo Gmail (SMTP, até ~20s de
    // tolerância numa conexão lenta) era a ÚLTIMA coisa que a função fazia
    // antes de responder pro corretor — e empurrava o tempo total da função
    // pra perto do limite (ou passava dele), MESMO com a transação já salva
    // no banco antes disso. Por isso o corretor via um erro assustador de
    // "não foi possível concluir o cadastro" quando na verdade o cadastro já
    // tinha sido concluído — só o email de aviso é que travou.
    //
    // A partir de agora, tudo relacionado ao email (baixar anexo, montar o
    // HTML, mandar pelo Gmail) roda DEPOIS que a resposta já foi devolvida
    // pro corretor (after(), do Next.js) — nunca mais atrasa nem arrisca
    // travar a confirmação do cadastro. Se o email falhar, vai pra
    // Configurações > Erros de cadastro (mesmo lugar de qualquer outra
    // falha técnica do sistema) — o corretor não precisa mais ficar sabendo
    // disso na hora, só o administrativo, que já acompanha essa tela.
    const documentosEnviados = parseDocumentos(formData);

    after(async () => {
      try {
        const [imovelInfo, vendedorInfo, compradoresInfo, lojaInfo] = await Promise.all([
          prisma.imoveis.findUnique({ where: { id: imovelId }, select: { endereco: true } }),
          prisma.clientes.findUnique({ where: { id: vendedorPrincipalId }, select: { nome: true } }),
          prisma.clientes.findMany({ where: { id: { in: compradorIds } }, select: { nome: true } }),
          prisma.lojas.findUnique({ where: { id: lojaId }, select: { nome: true } })
        ]);

        const linksDocumentosHtml = await montarLinksDocumentos(documentosEnviados);
        const anexosDocumentos = await montarAnexosDocumentos(documentosEnviados);

        const linhasResumo = [
          `<strong>Id:</strong> ${novo.id_legado ?? novo.id}`,
          `<strong>Loja:</strong> ${lojaInfo?.nome ?? "—"}`,
          `<strong>Corretor que cadastrou:</strong> ${session.nome}`,
          `<strong>Imóvel:</strong> ${imovelInfo?.endereco ?? "—"}${!imovelIdExistente ? " (imóvel novo, cadastrado agora)" : ""}`,
          `<strong>Cliente vendedor:</strong> ${vendedorInfo?.nome ?? "—"}`,
          `<strong>Cliente(s) comprador(es):</strong> ${compradoresInfo.map((c) => c.nome).join(", ") || "—"}`,
          `<strong>Valor da transação:</strong> ${formatMoeda(valorTransacao)}`,
          `<strong>Data do cadastro:</strong> ${formatData(dataCadastro)}`,
          `<strong>Momento de entrega das chaves:</strong> ${chave ?? "—"}`,
          `<strong>Honorário informado pelo corretor:</strong> ${porcHonorario ? `${(porcHonorario * 100).toFixed(2)}%` : "—"}`,
          compraSemGestao
            ? "<strong>Gestão:</strong> compra sem gestão (venda direta)"
            : gestaoId
            ? "<strong>Gestão:</strong> vinculada automaticamente a uma gestão já cadastrada"
            : historicoData || historicoPrazoMeses || historicoValor
            ? `<strong>Gestão antiga (não cadastrada):</strong> assinatura ${historicoData ? formatData(historicoData) : "—"}, prazo ${historicoPrazoMeses ?? "—"} meses, valor da época ${historicoValor ? formatMoeda(historicoValor) : "—"}`
            : "<strong>Gestão:</strong> nenhuma encontrada e nenhum dado histórico informado"
        ];

        const html = `
          <div style="font-family: sans-serif; font-size: 14px; color: #1f2937;">
            <p>Nova <strong>Elaboração de Compra e Venda</strong> cadastrada pelo portal do corretor.</p>
            <p>${linhasResumo.join("<br/>")}</p>
            ${linksDocumentosHtml}
            <p style="color:#6b7280; font-size:12px;">A divisão do comissionamento entre os corretores ainda precisa ser preenchida no administrativo.</p>
          </div>
        `;

        // .trim(): env com espaço/quebra colada errada no Vercel deixa de
        // ser "vazia" e o `||` não cai no fallback — ver comentário igual
        // em app/portal/locacao/actions.ts.
        const destinoEmail = (process.env.EMAIL_ADM_COMPRA_VENDA || "").trim() || EMAIL_DESTINO_PADRAO;

        const resultadoEmail = await enviarEmail({
          to: destinoEmail,
          subject: `Compra e Venda ${novo.id_legado ?? ""} — ${imovelInfo?.endereco ?? "imóvel sem endereço"}`,
          html,
          attachments: anexosDocumentos
        });

        await logAlteracaoPortal({
          parceiroId: session.parceiroId,
          entidadeTipo: "transacoes",
          entidadeId: novo.id,
          acao: resultadoEmail.ok ? "email_compra_venda_enviado" : "email_compra_venda_falhou",
          dadosDepois: {
            para: destinoEmail,
            anexos: anexosDocumentos.length,
            docs_como_link: Math.max(0, documentosEnviados.length - anexosDocumentos.length),
            erro: resultadoEmail.ok ? undefined : resultadoEmail.erro
          }
        }).catch(() => undefined);

        if (!resultadoEmail.ok) {
          await registrarEJogarErro({
            entidadeTipo: "transacoes",
            entidadeId: novo.id,
            acao: "enviar_email_compra_venda",
            erro: new Error(resultadoEmail.erro)
          }).catch(() => undefined);
        }
      } catch (erroEmail) {
        await registrarEJogarErro({
          entidadeTipo: "transacoes",
          entidadeId: novo.id,
          acao: "enviar_email_compra_venda",
          erro: erroEmail instanceof Error ? erroEmail : new Error(String(erroEmail))
        }).catch(() => undefined);
      }
    });

    return { ok: true, idLegado: novo.id_legado, incompleto };
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    return { ok: false, erro: mensagem };
  }
}
