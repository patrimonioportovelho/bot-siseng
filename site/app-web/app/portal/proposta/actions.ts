"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePortalSession } from "@/lib/portal-auth";
import { logAlteracaoPortal } from "@/lib/auth";
import { valorEditavelParaDecimal } from "@/lib/format";
import { gerarDocumento } from "@/lib/documentos/gerar";
import { registrarEJogarErro } from "@/lib/erros";
import { buscarClienteDuplicado, mensagemClienteDuplicado } from "@/lib/clientes/duplicidade";
import { validarCpfCnpj } from "@/lib/clientes/validacao";
import { montarEnderecoPF } from "@/lib/clientes/endereco";
import { resolverImovelDaProposta, type SituacaoImovel } from "@/lib/imoveis/da-proposta";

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

function data(formData: FormData, campo: string): Date | null {
  const t = texto(formData, campo);
  if (t === null) return null;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Um cliente do formulário — ou já cadastrado deste corretor (clienteId
// presente, reaproveitado sem edição), ou novo (digitado na hora). Mesmo
// padrão do formulário de Contrato de Gestão, mas só um cliente por
// proposta (o template não tem bloco de assinaturas adicionais).
type ClienteDigitado = {
  clienteId?: string;
  tipoCliente: string;
  nome: string;
  rg: string;
  cpfCnpj: string;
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
  dataNascimento: string;
  estadoCivil: string;
  uniaoEstavel: string;
  profissao: string;
  bancoId: string;
  codigoBanco: string;
  agencia: string;
  conta: string;
  tipoConta: string;
  tipoPix: string;
  pix: string;
};

// "" (não perguntado) vira NULL, "true"/"false" viram booleano de verdade —
// usado no campo uniao_estavel (só existe quando estado_civil pede).
function booleanoTri(v: string): boolean | null {
  if (v === "true") return true;
  if (v === "false") return false;
  return null;
}

function parseCliente(formData: FormData): ClienteDigitado | null {
  const bruto = texto(formData, "clienteJson");
  if (!bruto) return null;
  try {
    const c = JSON.parse(bruto);
    const cliente: ClienteDigitado = {
      clienteId: typeof c?.clienteId === "string" && c.clienteId.length > 0 ? c.clienteId : undefined,
      tipoCliente: String(c?.tipoCliente ?? "").trim(),
      nome: String(c?.nome ?? "").trim(),
      rg: String(c?.rg ?? "").trim(),
      cpfCnpj: String(c?.cpfCnpj ?? "").trim(),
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
      dataNascimento: String(c?.dataNascimento ?? "").trim(),
      estadoCivil: String(c?.estadoCivil ?? "").trim(),
      uniaoEstavel: String(c?.uniaoEstavel ?? "").trim(),
      profissao: String(c?.profissao ?? "").trim(),
      bancoId: String(c?.bancoId ?? "").trim(),
      codigoBanco: String(c?.codigoBanco ?? "").trim(),
      agencia: String(c?.agencia ?? "").trim(),
      conta: String(c?.conta ?? "").trim(),
      tipoConta: String(c?.tipoConta ?? "").trim(),
      tipoPix: String(c?.tipoPix ?? "").trim(),
      pix: String(c?.pix ?? "").trim()
    };
    return cliente.clienteId || cliente.nome.length > 0 ? cliente : null;
  } catch {
    return null;
  }
}

// Uma condição de pagamento digitada no formulário — mesmos campos de
// condicoes_pagamento (transação de Compra e Venda), mas aqui NUNCA vira
// registro na tabela: a proposta não é uma transação de verdade, só junta
// tudo numa linha de texto pro {{FormaPagamento}} do documento.
type CondicaoDigitada = {
  tipo: string;
  valor: string;
  forma_pagamento: string;
  parcelas: string;
  momento: string;
  data_pagamento: string;
};

function parseCondicoes(formData: FormData): CondicaoDigitada[] {
  const bruto = texto(formData, "condicoesJson");
  if (!bruto) return [];
  try {
    const lista = JSON.parse(bruto);
    if (!Array.isArray(lista)) return [];
    return lista.map((c) => ({
      tipo: String(c?.tipo ?? "").trim(),
      valor: String(c?.valor ?? "").trim(),
      forma_pagamento: String(c?.forma_pagamento ?? "").trim(),
      parcelas: String(c?.parcelas ?? "").trim(),
      momento: String(c?.momento ?? "").trim(),
      data_pagamento: String(c?.data_pagamento ?? "").trim()
    }));
  } catch {
    return [];
  }
}

// Item 2 da proposta: imóvel do cadastro ("siseng") ou de fora ("fora").
function escolhaDoImovel(formData: FormData) {
  return {
    modo: texto(formData, "modo_imovel") === "siseng" ? ("siseng" as const) : ("fora" as const),
    imovelId: texto(formData, "imovel_id")
  };
}

const AVISO_IMOVEL: Record<SituacaoImovel, string | null> = {
  escolhido: null,
  criado: "O imóvel entrou no cadastro do administrativo como imóvel de fora.",
  atualizado: "O cadastro do imóvel de fora foi atualizado junto.",
  ja_cadastrado: "Esse endereço já estava no SisEng: a proposta foi ligada ao cadastro existente, sem alterá-lo."
};

// Liga a proposta ao imóvel (e cria o imóvel de fora quando é o caso).
async function ligarImovel(
  formData: FormData,
  propostaId: string,
  imovelAtualId: string | null,
  parceiroId: string,
  valor: number
): Promise<{ ok: true; aviso: string | null } | { ok: false; erro: string }> {
  const { modo, imovelId } = escolhaDoImovel(formData);
  const r = await resolverImovelDaProposta({
    modo,
    imovelId,
    propostaId,
    imovelAtualId,
    dados: {
      descricao: texto(formData, "descricao"),
      tipoImovel: texto(formData, "tipo_imovel"),
      inscricao: texto(formData, "inscricao"),
      rua: texto(formData, "rua"),
      numero: texto(formData, "numero"),
      complemento: texto(formData, "complemento"),
      bairro: texto(formData, "bairro"),
      cidade: texto(formData, "cidade"),
      estado: texto(formData, "estado"),
      valor
    }
  });
  if (!r.ok) return r;
  await prisma.propostas.update({ where: { id: propostaId }, data: { imovel_id: r.imovelId } });
  if (r.situacao === "criado") {
    await logAlteracaoPortal({
      parceiroId,
      entidadeTipo: "imoveis",
      entidadeId: r.imovelId,
      acao: "criar_externo_via_proposta",
      dadosDepois: { proposta: propostaId }
    });
  }
  return { ok: true, aviso: AVISO_IMOVEL[r.situacao] };
}

function dataCurtaTexto(t: string): string {
  if (!t) return "";
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

// Mesma linha de condição de pagamento do contrato de compra e venda
// (linhaCondicaoPagamento em lib/documentos/gerar.ts), só que operando
// direto sobre o que o corretor digitou no formulário (não sobre um
// registro condicoes_pagamento de verdade).
function linhaCondicaoDigitada(c: CondicaoDigitada): string {
  const valorNum = c.valor ? valorEditavelParaDecimal(c.valor) : null;
  const partes = [
    `${c.tipo || "Parcela"}: R$ ${(valorNum ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    c.parcelas ? `em ${c.parcelas}x` : null,
    c.forma_pagamento ? `forma de pagamento ${c.forma_pagamento}` : null,
    c.momento ? `no momento ${c.momento}` : null,
    c.data_pagamento ? `com vencimento em ${dataCurtaTexto(c.data_pagamento)}` : null
  ].filter((p): p is string => Boolean(p));
  return partes.join(", ");
}

// Resolve o cliente (comprador/interessado) da proposta: reaproveita o já
// cadastrado quando escolhido (evita duplicar) ou cria um novo — mesma
// lógica pros dois pontos de entrada, criar proposta e editar proposta
// (extraída daqui em 13/09/2026 quando a edição foi adicionada).
async function resolverClienteDaProposta(
  clienteForm: ClienteDigitado,
  parceiroId: string
): Promise<{ ok: true; cliente: { id: string; nome: string } } | { ok: false; erro: string }> {
  if (clienteForm.clienteId) {
    const cliente = await prisma.clientes.findFirst({
      where: { id: clienteForm.clienteId, parceiro_id: parceiroId }
    });
    if (!cliente) {
      return { ok: false, erro: "O cliente selecionado não pertence ao seu cadastro." };
    }
    return { ok: true, cliente };
  }

  // Mesma checagem do Contrato de Gestão: a lista de "cliente já
  // cadastrado" só mostra os clientes do próprio corretor, então sem
  // isso seria fácil duplicar sem querer o cadastro que outro corretor
  // já fez pro mesmo cliente. Quem decide se transfere é o
  // administrativo, não o corretor digitando por cima.
  const erroDocumento = clienteForm.cpfCnpj ? validarCpfCnpj(clienteForm.cpfCnpj) : null;
  if (erroDocumento) return { ok: false, erro: erroDocumento };

  const duplicado = await buscarClienteDuplicado({ nome: clienteForm.nome, cpfCnpj: clienteForm.cpfCnpj });
  if (duplicado) {
    return { ok: false, erro: mensagemClienteDuplicado(duplicado, parceiroId) };
  }

  const dataNascimentoValida = (v: string) => {
    const d = v ? new Date(`${v}T00:00:00.000Z`) : null;
    return d && !Number.isNaN(d.getTime()) ? d : null;
  };
  const doc = digitos(clienteForm.cpfCnpj);
  // tipoCliente é sempre perguntado no formulário agora — o comprimento
  // do documento só entra como reforço pra rascunhos antigos sem o campo.
  const ehCnpj = clienteForm.tipoCliente === "Pessoa Jurídica" || (!clienteForm.tipoCliente && (doc?.length ?? 0) === 14);

  const endereco = ehCnpj
    ? clienteForm.endereco || null
    : await montarEnderecoPF({
        rua: clienteForm.rua || null,
        nPredial: clienteForm.nPredial || null,
        complemento: clienteForm.complemento || null,
        bairro: clienteForm.bairro || null,
        cidadeId: clienteForm.cidadeId || null,
        estadoId: clienteForm.estadoId || null
      });

  const cliente = await prisma.clientes
    .create({
      data: {
        nome: clienteForm.nome,
        tipo_cliente: ehCnpj ? "Pessoa Jurídica" : "Pessoa Física",
        rg: !ehCnpj ? clienteForm.rg || null : null,
        cpf: !ehCnpj ? doc : null,
        cnpj: ehCnpj ? doc : null,
        nome_mae: !ehCnpj ? clienteForm.nomeMae || null : null,
        nome_pai: !ehCnpj ? clienteForm.nomePai || null : null,
        data_nascimento: !ehCnpj ? dataNascimentoValida(clienteForm.dataNascimento) : null,
        cep: !ehCnpj ? digitos(clienteForm.cep) : null,
        rua: !ehCnpj ? clienteForm.rua || null : null,
        n_predial: !ehCnpj ? clienteForm.nPredial || null : null,
        complemento: !ehCnpj ? clienteForm.complemento || null : null,
        bairro: !ehCnpj ? clienteForm.bairro || null : null,
        estado_id: !ehCnpj ? clienteForm.estadoId || null : null,
        cidade_id: !ehCnpj ? clienteForm.cidadeId || null : null,
        endereco,
        estado_civil: !ehCnpj ? clienteForm.estadoCivil || null : null,
        uniao_estavel: !ehCnpj ? booleanoTri(clienteForm.uniaoEstavel) : null,
        profissao: !ehCnpj ? clienteForm.profissao || null : null,
        banco_id: clienteForm.bancoId || null,
        codigo_banco: clienteForm.codigoBanco || null,
        agencia: clienteForm.agencia || null,
        conta: clienteForm.conta || null,
        tipo_conta: clienteForm.tipoConta || null,
        tipo_pix: clienteForm.tipoPix || null,
        pix: clienteForm.pix || null,
        parceiro_id: parceiroId
      }
    })
    .catch((erro: unknown) => registrarEJogarErro({ entidadeTipo: "clientes", acao: "criar_via_portal_proposta", erro }));

  return { ok: true, cliente };
}

// Gera a Proposta de Compra e Venda a partir do formulário do portal:
// reaproveita o cliente já cadastrado quando escolhido (evita duplicar),
// cria um novo se for o caso, grava a proposta, liga ao imóvel (do cadastro ou
// de fora, ver lib/imoveis/da-proposta.ts) e gera o .docx.
export async function gerarPropostaAction(
  formData: FormData
): Promise<{ ok: true; url: string; aviso: string | null } | { ok: false; erro: string }> {
  const session = await requirePortalSession();

  try {
    const clienteForm = parseCliente(formData);
    if (!clienteForm) {
      return { ok: false, erro: "Informe o cliente (comprador/interessado) da proposta." };
    }
    const escolha = escolhaDoImovel(formData);
    if (escolha.modo === "siseng" && !escolha.imovelId) return { ok: false, erro: "Escolha o imóvel do SisEng." };

    const descricao = texto(formData, "descricao");
    const rua = texto(formData, "rua");
    const numero = texto(formData, "numero");
    const complemento = texto(formData, "complemento");
    const bairro = texto(formData, "bairro");
    const cidade = texto(formData, "cidade");
    const estado = texto(formData, "estado");
    const dataFechamento = data(formData, "data_fechamento") ?? new Date();

    const valorProposta = (() => {
      const t = texto(formData, "valor_proposta");
      return t ? valorEditavelParaDecimal(t) : null;
    })();
    if (!valorProposta) {
      return { ok: false, erro: "Informe o valor da proposta." };
    }

    const condicoes = parseCondicoes(formData);
    const formaPagamento = condicoes.map(linhaCondicaoDigitada).join("\n");

    const resolvido = await resolverClienteDaProposta(clienteForm, session.parceiroId);
    if (!resolvido.ok) return resolvido;
    const { cliente } = resolvido;

    const proposta = await prisma.propostas
      .create({
        data: {
          parceiro_id: session.parceiroId,
          cliente_id: cliente.id,
          descricao,
          rua,
          numero,
          complemento,
          bairro,
          cidade,
          estado,
          valor_proposta: valorProposta,
          forma_pagamento: formaPagamento || null,
          // Guarda a lista tal como digitada (não só o texto achatado acima)
          // pra tela de edição reabrir as mesmas linhas — ver
          // atualizarPropostaAction.
          condicoes_json: condicoes.length > 0 ? condicoes : Prisma.JsonNull,
          data_fechamento: dataFechamento
        }
      })
      .catch((erro: unknown) => registrarEJogarErro({ entidadeTipo: "propostas", acao: "criar_via_portal", erro }));

    const ligado = await ligarImovel(formData, proposta.id, null, session.parceiroId, valorProposta);
    if (!ligado.ok) return ligado;

    const url = await gerarDocumento({
      tipoDocumento: "proposta_compra_venda",
      entidadeTipo: "proposta",
      entidadeId: proposta.id
    });

    await logAlteracaoPortal({
      parceiroId: session.parceiroId,
      entidadeTipo: "propostas",
      entidadeId: proposta.id,
      acao: "gerar_proposta_compra_venda",
      dadosDepois: { cliente: cliente.nome, valor: String(valorProposta), url }
    });

    return { ok: true, url, aviso: ligado.aviso };
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    return { ok: false, erro: mensagem };
  }
}

// Edita uma proposta já gerada (13/09/2026 — pedido do usuário: a lista só
// mostrava "poucos detalhes" e não dava pra corrigir nada depois de gerada,
// só cadastrar outra do zero; depois, mesmo pedido: o formulário de edição
// deveria ser IGUAL ao de criação, com as informações "conversando entre
// si" — ou seja, reabrindo as mesmas condições de pagamento digitadas, não
// só um texto solto). Reaproveita a mesma resolução de cliente da criação e
// o mesmo `condicoesJson` do construtor "+ Adicionar condição".
//
// Propostas criadas ANTES de condicoes_json existir não têm lista
// estruturada — só o texto já achatado em forma_pagamento. Pra não perder
// esse texto se o corretor editar outra coisa sem mexer nas condições
// (a lista chega vazia do formulário), preserva o que já estava salvo
// quando a lista vier vazia; só sobrescreve quando o corretor de fato monta
// pelo menos uma condição.
//
// Sempre gera um novo arquivo (nunca sobrescreve o anterior no Storage —
// mesmo padrão do resto do módulo de documentos).
export async function atualizarPropostaAction(
  propostaId: string,
  formData: FormData
): Promise<{ ok: true; url: string; aviso: string | null } | { ok: false; erro: string }> {
  const session = await requirePortalSession();

  try {
    const propostaAtual = await prisma.propostas.findUnique({ where: { id: propostaId } });
    if (!propostaAtual || propostaAtual.parceiro_id !== session.parceiroId) {
      return { ok: false, erro: "Proposta não encontrada — atualize a página e tente de novo." };
    }

    const clienteForm = parseCliente(formData);
    if (!clienteForm) {
      return { ok: false, erro: "Informe o cliente (comprador/interessado) da proposta." };
    }
    const escolha = escolhaDoImovel(formData);
    if (escolha.modo === "siseng" && !escolha.imovelId) return { ok: false, erro: "Escolha o imóvel do SisEng." };

    const descricao = texto(formData, "descricao");
    const rua = texto(formData, "rua");
    const numero = texto(formData, "numero");
    const complemento = texto(formData, "complemento");
    const bairro = texto(formData, "bairro");
    const cidade = texto(formData, "cidade");
    const estado = texto(formData, "estado");
    const dataFechamento = data(formData, "data_fechamento") ?? propostaAtual.data_fechamento;

    const valorProposta = (() => {
      const t = texto(formData, "valor_proposta");
      return t ? valorEditavelParaDecimal(t) : null;
    })();
    if (!valorProposta) {
      return { ok: false, erro: "Informe o valor da proposta." };
    }

    const condicoes = parseCondicoes(formData);
    const formaPagamento = condicoes.length > 0 ? condicoes.map(linhaCondicaoDigitada).join("\n") : propostaAtual.forma_pagamento;
    const condicoesJson =
      condicoes.length > 0 ? condicoes : ((propostaAtual.condicoes_json as unknown as Prisma.InputJsonValue) ?? Prisma.JsonNull);

    const resolvido = await resolverClienteDaProposta(clienteForm, session.parceiroId);
    if (!resolvido.ok) return resolvido;
    const { cliente } = resolvido;

    const proposta = await prisma.propostas
      .update({
        where: { id: propostaId },
        data: {
          cliente_id: cliente.id,
          descricao,
          rua,
          numero,
          complemento,
          bairro,
          cidade,
          estado,
          valor_proposta: valorProposta,
          forma_pagamento: formaPagamento,
          condicoes_json: condicoesJson,
          data_fechamento: dataFechamento
        }
      })
      .catch((erro: unknown) => registrarEJogarErro({ entidadeTipo: "propostas", acao: "editar_via_portal", erro }));

    const ligado = await ligarImovel(formData, proposta.id, propostaAtual.imovel_id, session.parceiroId, valorProposta);
    if (!ligado.ok) return ligado;

    const url = await gerarDocumento({
      tipoDocumento: "proposta_compra_venda",
      entidadeTipo: "proposta",
      entidadeId: proposta.id
    });

    await logAlteracaoPortal({
      parceiroId: session.parceiroId,
      entidadeTipo: "propostas",
      entidadeId: proposta.id,
      acao: "editar_proposta_compra_venda",
      dadosDepois: { cliente: cliente.nome, valor: String(valorProposta), url }
    });

    return { ok: true, url, aviso: ligado.aviso };
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    return { ok: false, erro: mensagem };
  }
}
