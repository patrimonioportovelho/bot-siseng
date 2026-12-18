"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdminSession, requireAdm, logAlteracao, requireEdicao } from "@/lib/auth";
import { valorEditavelParaDecimal, percentualParaDecimal, hojeComoDataCalendario, statusCancelado } from "@/lib/format";
import { registrarEJogarErro } from "@/lib/erros";
import { sincronizarProprietariosExtra, sincronizarVinculosConjuge } from "@/lib/imoveis/proprietarios-extra";
import { STATUS_COMPRA_VENDA_CANCELAMENTO, ANDAMENTO_COMPRA_VENDA_PADRAO } from "@/lib/transacoes/opcoes";
import { mensagemDeErro as mensagemDe } from "@/lib/forms/resultado";
import { darPorAtendidoSeCancelada } from "@/lib/transacoes/distrato";

// Resolve o valor de `andamento` (só usado por Compra e Venda — ver
// comentário completo em prisma/schema.prisma) a cada criação/edição: se o
// Status novo for Distrato ou Cancelado, força "Cancelado" (regra pedida em
// 01/08/2026), independente do que veio no formulário. Fora isso, usa o que
// foi digitado, ou o que já estava salvo, ou o padrão ("Elaboração") pra
// registro novo.
function resolverAndamento(statusNovo: string | null, andamentoForm: string | null, andamentoAtual: string | null): string {
  if (statusNovo && STATUS_COMPRA_VENDA_CANCELAMENTO.includes(statusNovo)) return "Cancelado";
  return andamentoForm || andamentoAtual || ANDAMENTO_COMPRA_VENDA_PADRAO;
}

function texto(formData: FormData, campo: string): string | null {
  const v = formData.get(campo);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

function inteiro(formData: FormData, campo: string): number | null {
  const t = texto(formData, campo);
  if (t === null) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function valorMonetario(formData: FormData, campo: string): number | null {
  const t = texto(formData, campo);
  if (t === null) return null;
  return valorEditavelParaDecimal(t);
}

function percentual(formData: FormData, campo: string): number | null {
  const t = texto(formData, campo);
  if (t === null) return null;
  return percentualParaDecimal(t);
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

// Id sequencial só para transações novas cadastradas pelo site — os
// registros importados da planilha legada usam um id_legado curto (hash),
// sem esse padrão. Prefixo diferente por tipo (LOC-/CV-) pra dar pra
// reconhecer de cara no rótulo, mesmo padrão do ADM- em administrações.
async function gerarProximoId(tipo: string): Promise<string> {
  const prefixo = tipo === "Locação" ? "LOC-" : "CV-";
  const registros = await prisma.transacoes.findMany({
    where: { id_legado: { startsWith: prefixo } },
    select: { id_legado: true }
  });

  let maior = 0;
  for (const r of registros) {
    const n = Number(r.id_legado?.replace(prefixo, ""));
    if (Number.isFinite(n) && n > maior) maior = n;
  }

  return `${prefixo}${String(maior + 1).padStart(4, "0")}`;
}

// O Cliente Proprietário de uma transação não é escolhido no formulário —
// vem direto do(s) proprietário(s) já cadastrados no Imóvel (o primeiro da
// lista, mesma regra usada nos dados bancários do contrato de
// administração). Se o imóvel não tiver proprietário nenhum, bloqueia:
// não dá pra qualificar a parte vendedora/locadora sem isso.
async function proprietarioDoImovel(imovelId: string): Promise<string> {
  const primeiro = await prisma.imoveis_proprietarios.findFirst({
    where: { imovel_id: imovelId },
    orderBy: { ordem: "asc" },
    select: { cliente_id: true }
  });
  if (!primeiro) {
    throw new Error(
      "O imóvel selecionado não tem nenhum proprietário cadastrado — adicione ao menos um em Imóveis antes de criar a transação."
    );
  }
  return primeiro.cliente_id;
}

function camposEditaveis(formData: FormData) {
  return {
    status: texto(formData, "status"),
    adm_imovel_id: texto(formData, "adm_imovel_id"),
    garantia: texto(formData, "garantia"),
    valor_caucao: valorMonetario(formData, "valor_caucao"),
    pg_caucao: texto(formData, "pg_caucao"),
    data_assinatura: data(formData, "data_assinatura"),
    data_vencimento: data(formData, "data_vencimento"),
    dia_vencimento: inteiro(formData, "dia_vencimento"),
    prazo_contrato_meses: inteiro(formData, "prazo_contrato_meses"),
    tem_parceria: booleano(formData, "tem_parceria"),
    porc_parceria: percentual(formData, "porc_parceria"),
    parceiro_externo_id: texto(formData, "parceiro_externo_id"),
    corretor_proprietario_id: texto(formData, "corretor_proprietario_id"),
    corretor_contraparte_id: texto(formData, "corretor_contraparte_id"),
    status_honorario: texto(formData, "status_honorario") ?? "Pendente",
    valor_transacao: valorMonetario(formData, "valor_transacao") ?? 0,
    porc_honorario: percentual(formData, "porc_honorario") ?? 0,
    porc_corretor_proprietario: percentual(formData, "porc_corretor_proprietario") ?? 0,
    porc_corretor_contraparte: percentual(formData, "porc_corretor_contraparte") ?? 0,
    porc_imobiliaria: percentual(formData, "porc_imobiliaria") ?? 0,
    encargos: formData.getAll("encargos").map((v) => String(v)),
    iptu: valorMonetario(formData, "iptu"),
    trsd: valorMonetario(formData, "trsd"),
    condominio: valorMonetario(formData, "condominio"),
    forma_pagamento: texto(formData, "forma_pagamento"),
    finalidade_locacao: texto(formData, "finalidade_locacao"),
    chave: texto(formData, "chave"),
    tem_vistoria: booleano(formData, "tem_vistoria"),
    arquivo_vistoria_url: texto(formData, "arquivo_vistoria_url"),
    observacao: texto(formData, "observacao"),
    pasta_url: texto(formData, "pasta_url"),
    updated_at: new Date()
  };
}

// Achado de auditoria (31/08/2026, caso CV-0015): dava pra digitar uma %
// de comissão pro corretor do proprietário/contraparte SEM selecionar o
// corretor no seletor ao lado (campos desacoplados no formulário — ver
// components/transacao-form.tsx) e o formulário salvava normalmente: %
// > 0 com corretor_*_id null. Isso derruba silenciosamente a linha do
// corretor no rateio automático (rateio-form.tsx só gera linha quando
// `transacao.corretor_* && valor > 0`) e, se o admin lança o repasse
// manualmente em Financeiro depois, pode sair sem parceiro_id vinculado
// (despesa "órfã", sem dono). Mesmo raciocínio pra parceria externa
// (tem_parceria/porc_parceria/parceiro_externo_id). Bloqueado aqui, na
// Server Action — é o único ponto por onde toda criação/edição de
// transação passa, então protege tanto o formulário quanto qualquer
// chamada futura.
function validarComissoesTransacao(campos: ReturnType<typeof camposEditaveis>, formData: FormData): string | null {
  // Achado do caso LOC-0027 (16/10/2026): texto preenchido mas não numérico
  // (ex.: "cem", "10..5") virava 0 em silêncio e a tela "salvava com sucesso"
  // sem gravar nada. Agora o campo preenchido que não dá pra ler é erro.
  const rotulos: Record<string, string> = {
    porc_honorario: "Honorário total (%)",
    porc_parceria: "% da parceria",
    porc_corretor_proprietario: "% corretor do proprietário",
    porc_corretor_contraparte: "% corretor da contraparte"
  };
  for (const [campo, rotulo] of Object.entries(rotulos)) {
    const bruto = texto(formData, campo);
    if (bruto !== null && percentualParaDecimal(bruto) === null) {
      return `${rotulo}: "${bruto}" não é um número válido — digite só o número (ex.: 6 ou 22,5).`;
    }
  }
  // Campo é em %, não em R$: alguém digitou 2513,00 (o valor em reais) e a
  // tela calculou R$ 75.390,00 de honorário (2513% de R$ 3.000). Honorário e
  // as frações de rateio nunca passam de 100%.
  const acima100 = [
    ["Honorário total (%)", campos.porc_honorario],
    ["% da parceria", campos.porc_parceria ?? 0],
    ["% corretor do proprietário", campos.porc_corretor_proprietario],
    ["% corretor da contraparte", campos.porc_corretor_contraparte]
  ] as const;
  for (const [rotulo, valor] of acima100) {
    if (valor > 1) {
      return `${rotulo} não pode passar de 100% — esse campo é em porcentagem, não em reais (para um honorário de R$ 2.513,00 sobre um aluguel de R$ 3.000,00, digite 83,77).`;
    }
  }
  // Corretores com % de comissão mas Honorário total zerado: o rateio e os
  // dashboards calculam tudo em cima do honorário, então ficaria tudo R$ 0,00
  // (foi o que aconteceu na LOC-0027, criada no portal sem o honorário).
  // Transação cancelada/distratada não entra nessa trava.
  const cancelada = statusCancelado(campos.status) || campos.status === "Distrato";
  if (
    !cancelada &&
    !(campos.porc_honorario > 0) &&
    (campos.porc_corretor_proprietario > 0 || campos.porc_corretor_contraparte > 0)
  ) {
    return "Honorário total (%) não foi informado (está 0%), mas há % de comissão para corretor — informe o Honorário total para o rateio calcular.";
  }
  if (campos.porc_corretor_proprietario > 0 && !campos.corretor_proprietario_id) {
    return "Há % de comissão para o corretor do proprietário, mas nenhum corretor foi selecionado — selecione o corretor ou zere a %.";
  }
  if (campos.porc_corretor_contraparte > 0 && !campos.corretor_contraparte_id) {
    return "Há % de comissão para o corretor da contraparte, mas nenhum corretor foi selecionado — selecione o corretor ou zere a %.";
  }
  if (campos.tem_parceria && (campos.porc_parceria ?? 0) > 0 && !campos.parceiro_externo_id) {
    return "Há % de parceria informada, mas nenhum parceiro externo foi selecionado — selecione o parceiro ou zere a %.";
  }
  return null;
}

// O(s) Cliente(s) Interessado(s) (comprador/locatário) pode ser mais de um
// — mesma lógica dos proprietários de Imóvel. cliente_contraparte_id
// continua guardando o primeiro da lista, pra compatibilidade com o resto
// do sistema (relatórios, filtros antigos etc.).
async function sincronizarInteressados(transacaoId: string, formData: FormData) {
  const ids = formData
    .getAll("interessado_id")
    .map((v) => String(v).trim())
    .filter((v) => v.length > 0);

  await prisma
    .$transaction([
      prisma.transacoes_contrapartes.deleteMany({ where: { transacao_id: transacaoId } }),
      ...(ids.length > 0
        ? [
            prisma.transacoes_contrapartes.createMany({
              data: ids.map((clienteId, ordem) => ({ transacao_id: transacaoId, cliente_id: clienteId, ordem }))
            })
          ]
        : [])
    ])
    .catch((erro) =>
      registrarEJogarErro({ entidadeTipo: "transacoes_contrapartes", entidadeId: transacaoId, acao: "sincronizar", erro })
    );
}

// Condições de pagamento (o "negócio": entrada, saldo financiado, parcelado,
// permuta etc.) — o formulário manda a lista inteira serializada em JSON num
// campo hidden só, aqui apaga tudo e recria (mesmo padrão dos Interessados).
// Linha sem valor numérico válido é descartada (valor é NOT NULL na tabela).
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
      // Comissionamento vinculado a este pagamento — ver comentário no
      // schema.prisma (condicoes_pagamento.gera_comissao). O formulário manda
      // porc_comissao como texto digitado ("50" = 50%) — percentualParaDecimal
      // converte pra fração (0.5), igual porc_honorario/porc_corretor_* etc.
      const geraComissao = c.gera_comissao === true || c.gera_comissao === "true";
      const porcComissao = geraComissao ? percentualParaDecimal(String(c.porc_comissao ?? "").trim()) : null;
      const descontoComissaoTxt = String(c.desconto_comissao ?? "").trim();
      const descontoComissao = geraComissao && descontoComissaoTxt ? valorEditavelParaDecimal(descontoComissaoTxt) : null;
      return {
        tipo: String(c.tipo ?? "").trim() || null,
        valor,
        forma_pagamento: String(c.forma_pagamento ?? "").trim() || null,
        parcelas: Number.isFinite(parcelasNum) ? Math.trunc(parcelasNum) : null,
        momento: String(c.momento ?? "").trim() || null,
        data_pagamento: dataPagamento && !Number.isNaN(dataPagamento.getTime()) ? dataPagamento : null,
        descricao: String(c.descricao ?? "").trim() || null,
        gera_comissao: geraComissao,
        porc_comissao: porcComissao,
        desconto_comissao: descontoComissao
      };
    })
    .filter((c): c is typeof c & { valor: number } => c.valor !== null);

  await prisma
    .$transaction([
      prisma.condicoes_pagamento.deleteMany({ where: { transacao_id: transacaoId } }),
      ...(linhas.length > 0
        ? [
            prisma.condicoes_pagamento.createMany({
              data: linhas.map((c) => ({ transacao_id: transacaoId, ...c }))
            })
          ]
        : [])
    ])
    .catch((erro) =>
      registrarEJogarErro({ entidadeTipo: "condicoes_pagamento", entidadeId: transacaoId, acao: "sincronizar", erro })
    );
}

// Participantes extra no rateio do honorário (ex.: coordenador de vendas),
// além dos dois corretores fixos já cadastrados em transacoes — só existe
// no formulário do admin (TransacaoForm), nunca no portal do corretor,
// então não precisa de checagem extra de permissão além do
// requireAdminSession já feito em criar/atualizarTransacaoAction. Mesmo
// padrão apaga-tudo-e-recria dos Interessados/Condições de pagamento.
async function sincronizarComissaoExtra(transacaoId: string, formData: FormData) {
  const bruto = texto(formData, "comissao_extra_json");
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
    .map((c) => ({
      parceiro_id: String(c.parceiro_id ?? "").trim(),
      papel: String(c.papel ?? "").trim() || null,
      // Mesmo texto-digitado-vira-fração de porc_comissao acima — o
      // formulário manda "5" (= 5%), grava 0.05.
      porcentagem: percentualParaDecimal(String(c.porcentagem ?? "").trim()) ?? 0,
      observacao: String(c.observacao ?? "").trim() || null
    }))
    .filter((c) => c.parceiro_id.length > 0);

  await prisma
    .$transaction([
      prisma.transacoes_comissao_extra.deleteMany({ where: { transacao_id: transacaoId } }),
      ...(linhas.length > 0
        ? [
            prisma.transacoes_comissao_extra.createMany({
              data: linhas.map((c) => ({ transacao_id: transacaoId, ...c }))
            })
          ]
        : [])
    ])
    .catch((erro) =>
      registrarEJogarErro({ entidadeTipo: "transacoes_comissao_extra", entidadeId: transacaoId, acao: "sincronizar", erro })
    );
}

// Gold Standard de tratamento de erro (ver lib/forms/resultado.ts) — as
// actions dos formulários grandes retornam { erro } em vez de lançar
// exceção — o erro aparece inline no formulário e o que foi digitado
// continua intacto (antes, qualquer erro derrubava a página pro error
// boundary e apagava tudo). O registro no logs_erro não muda:
// registrarEJogarErro grava antes de lançar e o catch aqui só transforma o
// throw em retorno.
import type { ResultadoFormulario } from "@/lib/forms/resultado";
export type { ResultadoFormulario } from "@/lib/forms/resultado";

export async function criarTransacaoAction(_prev: unknown, formData: FormData): Promise<ResultadoFormulario> {
  await requireEdicao(["locacao", "compra_venda"]);

  const tipo = texto(formData, "tipo");
  const lojaId = texto(formData, "loja_id");
  const imovelId = texto(formData, "imovel_id");
  const interessadosIds = formData
    .getAll("interessado_id")
    .map((v) => String(v).trim())
    .filter((v) => v.length > 0);

  if (!tipo || !lojaId || !imovelId) {
    return { erro: "Tipo, Loja e Imóvel são obrigatórios." };
  }
  if (interessadosIds.length === 0) {
    return { erro: "Adicione ao menos um Cliente Interessado." };
  }

  const campos = camposEditaveis(formData);
  const erroComissao = validarComissoesTransacao(campos, formData);
  if (erroComissao) return { erro: erroComissao };

  let novoId: string;
  try {
    // Antes de exigir um proprietário já cadastrado: se o admin adicionou
    // algum co-titular esquecido pelo corretor direto neste formulário
    // (components/adicionar-proprietario-imovel.tsx), grava primeiro.
    await sincronizarProprietariosExtra(imovelId, formData);
    await sincronizarVinculosConjuge(formData);
    const clienteId = await proprietarioDoImovel(imovelId);
    const idLegado = await gerarProximoId(tipo);
    const ehCompraVenda = tipo === "Compra e Venda";

    const novo = await prisma.transacoes
      .create({
        data: {
          ...campos,
          tipo,
          loja_id: lojaId,
          imovel_id: imovelId,
          cliente_id: clienteId,
          cliente_contraparte_id: interessadosIds[0],
          id_legado: idLegado,
          // Dia do cadastro: sempre gravado pelo servidor, nunca digitado.
          data_cadastro: hojeComoDataCalendario(),
          andamento: ehCompraVenda ? resolverAndamento(campos.status, texto(formData, "andamento"), null) : null
        }
      })
      .catch((erro) => registrarEJogarErro({ entidadeTipo: "transacoes", acao: "criar", erro }));

    await sincronizarInteressados(novo.id, formData);
    await sincronizarCondicoesPagamento(novo.id, formData);
    await sincronizarComissaoExtra(novo.id, formData);

    await logAlteracao({
      entidadeTipo: "transacoes",
      entidadeId: novo.id,
      acao: "criar",
      dadosDepois: { id_legado: novo.id_legado, tipo: novo.tipo, status: novo.status }
    });
    novoId = novo.id;
  } catch (erro) {
    return { erro: mensagemDe(erro) };
  }

  revalidatePath("/transacoes/locacao");
  revalidatePath("/transacoes/venda");
  redirect(`/transacoes/${novoId}?salvo=1`);
}

export async function atualizarTransacaoAction(_prev: unknown, formData: FormData): Promise<ResultadoFormulario> {
  const sessaoEdicao = await requireEdicao(["locacao", "compra_venda"]);

  const id = texto(formData, "transacaoId");
  if (!id) return { erro: "Transação inválida." };

  const imovelId = texto(formData, "imovel_id");
  if (!imovelId) return { erro: "Imóvel é obrigatório." };

  const interessadosIds = formData
    .getAll("interessado_id")
    .map((v) => String(v).trim())
    .filter((v) => v.length > 0);
  if (interessadosIds.length === 0) {
    return { erro: "Adicione ao menos um Cliente Interessado." };
  }

  const antes = await prisma.transacoes.findUnique({ where: { id } });
  if (!antes) return { erro: "Transação não encontrada." };

  const campos = camposEditaveis(formData);
  const erroComissao = validarComissoesTransacao(campos, formData);
  if (erroComissao) return { erro: erroComissao };

  try {
    await sincronizarProprietariosExtra(imovelId, formData);
    await sincronizarVinculosConjuge(formData);
    const clienteId = await proprietarioDoImovel(imovelId);
    const ehCompraVenda = antes.tipo === "Compra e Venda";
    const assinado = await prisma.contratos_cv.findFirst({ where: { transacao_id: id, status: "assinado" }, select: { assinado_em: true } });

    const depois = await prisma.transacoes
      .update({
        where: { id },
        data: {
          ...campos,
          // contrato assinado pelo sistema: a data é a dele
          ...(assinado?.assinado_em ? { data_assinatura: assinado.assinado_em } : {}),
          imovel_id: imovelId,
          cliente_id: clienteId,
          cliente_contraparte_id: interessadosIds[0],
          ...(ehCompraVenda
            ? { andamento: resolverAndamento(campos.status, texto(formData, "andamento"), antes.andamento) }
            : {})
        }
      })
      .catch((erro) => registrarEJogarErro({ entidadeTipo: "transacoes", entidadeId: id, acao: "editar", erro }));

    await sincronizarInteressados(id, formData);
    await sincronizarCondicoesPagamento(id, formData);
    await sincronizarComissaoExtra(id, formData);

    await logAlteracao({
      entidadeTipo: "transacoes",
      entidadeId: id,
      acao: "editar",
      dadosAntes: antes,
      dadosDepois: depois
    });
    // pedido de distrato do corretor em aberto: pôr a venda em Distrato/Cancelado por aqui também o atende
    await darPorAtendidoSeCancelada(id, depois.status, sessaoEdicao.parceiroId);
  } catch (erro) {
    return { erro: mensagemDe(erro) };
  }

  revalidatePath(`/transacoes/${id}`);
  revalidatePath("/transacoes/locacao");
  revalidatePath("/transacoes/venda");
  redirect(`/transacoes/${id}?salvo=1`);
}

// Ação enxuta usada só para o select de troca rápida de status dentro da
// tela de Administração.
//
// Tratamento de erro (16/08/2026, revisão P1 do sistema): antes qualquer
// throw aqui derrubava a tela de Administração inteira pro error boundary —
// não perdia formulário nenhum (é só um <select> que salva sozinho), mas
// ainda era uma experiência ruim sem necessidade. Agora um erro volta pra
// mesma tela de Administração com ?erro=... na URL (banner vermelho, ver
// app/administracoes/[id]/page.tsx) em vez de quebrar a página. O caminho
// de sucesso continua idêntico: sem redirect, só revalidatePath — o select
// "salva sozinho" continua funcionando exatamente igual.
export async function atualizarStatusTransacaoAction(formData: FormData) {
  const sessaoEdicao = await requireEdicao(["locacao", "compra_venda"]);

  const idRaw = formData.get("transacaoId");
  const statusRaw = formData.get("status");
  const admImovelIdRaw = formData.get("admImovelId");
  const admImovelId = typeof admImovelIdRaw === "string" && admImovelIdRaw ? admImovelIdRaw : null;
  const voltarPara = admImovelId ? `/administracoes/${admImovelId}` : "/transacoes/locacao";

  try {
    if (typeof idRaw !== "string" || typeof statusRaw !== "string" || !idRaw || !statusRaw) {
      throw new Error("Transação ou status inválido.");
    }
    const id = idRaw;
    const status = statusRaw;

    const antes = await prisma.transacoes.findUnique({ where: { id } });
    if (!antes) throw new Error("Transação não encontrada.");

    const ehCompraVenda = antes.tipo === "Compra e Venda";

    const depois = await prisma.transacoes
      .update({
        where: { id },
        data: {
          status,
          updated_at: new Date(),
          // Troca rápida de status também aplica a regra de andamento (ver
          // resolverAndamento acima) — sem isso, mudar o status pra Distrato/
          // Cancelado por aqui deixaria o andamento parado na etapa antiga.
          ...(ehCompraVenda ? { andamento: resolverAndamento(status, null, antes.andamento) } : {})
        }
      })
      .catch((erro) => registrarEJogarErro({ entidadeTipo: "transacoes", entidadeId: id, acao: "atualizar_status", erro }));

    await logAlteracao({
      entidadeTipo: "transacoes",
      entidadeId: id,
      acao: "editar",
      dadosAntes: { status: antes.status },
      dadosDepois: { status: depois.status }
    });
    await darPorAtendidoSeCancelada(id, depois.status, sessaoEdicao.parceiroId);
  } catch (erro) {
    redirect(`${voltarPara}?erro=${encodeURIComponent(mensagemDe(erro))}`);
  }

  if (admImovelId) revalidatePath(`/administracoes/${admImovelId}`);
  revalidatePath("/transacoes/locacao");
  revalidatePath("/transacoes/venda");
}

// Lote de boletos (Recebimentos) de uma Locação — sempre a partir de uma
// prévia editável montada no cliente (components/gerar-boletos-form.tsx):
// aqui só valida e grava o que já veio revisado, não recalcula nada (a
// conta de caução/honorário/mensal tem casos atípicos demais pra travar
// no servidor — é por isso que a tela deixa cada linha editável antes de
// confirmar).
//
// Tratamento de erro (16/08/2026, revisão P1 do sistema): essa é uma das
// duas ações do sistema em que um erro tinha custo de verdade além do
// "clique de novo" — a prévia é montada e ajustada linha a linha na tela
// (components/gerar-boletos-form.tsx), e um throw aqui derrubava tudo isso
// pro error boundary. Agora segue o mesmo padrão { erro } + useActionState
// já usado nos formulários grandes (ver ResultadoFormulario acima): o erro
// aparece inline, sem sair da tela, com as linhas editadas intactas.
export async function gerarBoletosAction(_prev: unknown, formData: FormData): Promise<ResultadoFormulario> {
  await requireEdicao(["locacao", "compra_venda"]);

  const transacaoId = texto(formData, "transacao_id");
  const linhasTexto = texto(formData, "linhas");
  if (!transacaoId || !linhasTexto) return { erro: "Dados incompletos para gerar os boletos." };

  let linhas: Array<{ categoria_id: string; valor: number; vencimento: string; descricao: string }>;
  try {
    linhas = JSON.parse(linhasTexto);
  } catch {
    return { erro: "Boletos inválidos." };
  }
  if (!Array.isArray(linhas) || linhas.length === 0) {
    return { erro: "Nenhum boleto informado." };
  }

  try {
    const transacao = await prisma.transacoes.findUnique({ where: { id: transacaoId } });
    if (!transacao) return { erro: "Transação não encontrada." };
    if (transacao.tipo !== "Locação") return { erro: "Gerar boletos só vale para transações de Locação." };

    const linhasValidas = linhas.filter(
      (l) => l.categoria_id && l.valor > 0 && l.vencimento && !Number.isNaN(new Date(l.vencimento + "T00:00:00").getTime())
    );
    if (linhasValidas.length === 0) {
      return { erro: "Nenhuma linha válida pra gerar (confira categoria, valor e vencimento de cada uma)." };
    }

    const criados = await prisma
      .$transaction(
      linhasValidas.map((l) =>
        prisma.movimentacoes.create({
          data: {
            tipo: "Recebimento",
            categoria_id: l.categoria_id,
            transacao_id: transacaoId,
            cliente_proprietario_id: transacao.cliente_id,
            cliente_interessado_id: transacao.cliente_contraparte_id,
            descricao: l.descricao || null,
            valor: l.valor,
            vencimento: new Date(l.vencimento + "T00:00:00"),
            pago: false,
            gerado_automaticamente: true
          }
        })
      )
      )
      .catch((erro) => registrarEJogarErro({ entidadeTipo: "movimentacoes", entidadeId: transacaoId, acao: "gerar_movimentacao", erro }));

    await logAlteracao({
      entidadeTipo: "movimentacoes",
      entidadeId: transacaoId,
      acao: "criar",
      dadosDepois: { transacao_id: transacaoId, quantidade: criados.length, origem: "gerar_boletos" }
    });
  } catch (erro) {
    return { erro: mensagemDe(erro) };
  }

  revalidatePath(`/transacoes/${transacaoId}`);
  revalidatePath("/financeiro");
  redirect(`/transacoes/${transacaoId}?boletos=1`);
}

// Toggle rápido (fora do modo Editar) pra marcar se o boleto do mês já foi
// gerado/enviado — pedido do usuário pra acompanhar isso sem precisar abrir
// o formulário inteiro. Só faz sentido pra Locação com forma_pagamento =
// "Boleto" (o botão em si já só aparece nesse caso, ver transacao-detalhe.tsx).
export async function alternarBoletoEmitidoAction(formData: FormData) {
  await requireEdicao(["locacao", "compra_venda"]);

  const id = texto(formData, "transacaoId");
  const voltarPara = id ? `/transacoes/${id}` : "/transacoes/locacao";

  try {
    if (!id) throw new Error("Transação inválida.");

    const antes = await prisma.transacoes.findUnique({ where: { id }, select: { boleto_emitido: true } });
    if (!antes) throw new Error("Transação não encontrada.");

    const boletoEmitido = !antes.boleto_emitido;

    await prisma.transacoes
      .update({ where: { id }, data: { boleto_emitido: boletoEmitido, updated_at: new Date() } })
      .catch((erro) => registrarEJogarErro({ entidadeTipo: "transacoes", entidadeId: id, acao: "editar", erro }));

    await logAlteracao({
      entidadeTipo: "transacoes",
      entidadeId: id,
      acao: "editar",
      dadosAntes: { boleto_emitido: antes.boleto_emitido },
      dadosDepois: { boleto_emitido: boletoEmitido }
    });
  } catch (erro) {
    redirect(`${voltarPara}?erro=${encodeURIComponent(mensagemDe(erro))}`);
  }

  revalidatePath(`/transacoes/${id}`);
  revalidatePath("/transacoes/locacao");
  revalidatePath("/dashboard");
  redirect(`/transacoes/${id}`);
}

// "Apagar" aqui é sempre um soft-delete (excluido=true) — a transação
// costuma ter histórico real vinculado (pagamentos, movimentações,
// documentos já gerados) e um DELETE de verdade quebraria essas
// referências. Só ADM pode fazer isso.
export async function apagarTransacaoAction(formData: FormData) {
  const admin = await requireAdm();

  const id = texto(formData, "transacaoId");
  const voltarPara = id ? `/transacoes/${id}` : "/transacoes/locacao";
  let tipoTransacao: string | null = null;

  try {
    if (!id) throw new Error("Transação inválida.");

    const antes = await prisma.transacoes.findUnique({ where: { id } });
    if (!antes) throw new Error("Transação não encontrada.");
    tipoTransacao = antes.tipo;

    await prisma.transacoes
      .update({
        where: { id },
        data: { excluido: true, updated_at: new Date() }
      })
      .catch((erro) => registrarEJogarErro({ entidadeTipo: "transacoes", entidadeId: id, acao: "excluir", erro }));

    await logAlteracao({
      entidadeTipo: "transacoes",
      entidadeId: id,
      acao: "excluir",
      dadosAntes: { status: antes.status },
      dadosDepois: { excluido: true, excluido_por: admin.nome }
    });
  } catch (erro) {
    redirect(`${voltarPara}?erro=${encodeURIComponent(mensagemDe(erro))}`);
  }

  const lista = tipoTransacao === "Locação" ? "/transacoes/locacao" : "/transacoes/venda";
  revalidatePath(lista);
  redirect(`${lista}?excluido=1`);
}
