import { prisma } from "@/lib/prisma";
import { formatMoeda } from "@/lib/format";
import type { ModeloContrato } from "@/lib/contratos/modelos";

// Conferência assistida dos contratos controlados: o que está faltando ou estranho nos dados da transação antes de
// gerar. "erro" impede gerar minuta e contrato; "aviso" só chama atenção (dá para seguir).
export type ItemConferencia = { nivel: "erro" | "aviso" | "ok"; texto: string };

const vazio = (v: string | null | undefined) => !v || !v.trim();

async function conferirCompraVenda(transacaoId: string): Promise<{ itens: ItemConferencia[]; erros: number }> {
  const t = await prisma.transacoes.findUnique({
    where: { id: transacaoId },
    select: {
      tipo: true,
      valor_transacao: true,
      chave: true,
      porc_honorario: true,
      corretor_proprietario_id: true,
      corretor_contraparte_id: true,
      condicoes_pagamento: { select: { valor: true } },
      imoveis: {
        select: {
          endereco: true,
          matricula: true,
          inscricao: true,
          imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: { nome: true, cpf: true, cnpj: true, tipo_cliente: true, estado_civil: true, endereco: true, banco_id: true, agencia: true, conta: true, pix: true } } } }
        }
      },
      transacoes_contrapartes: { orderBy: { ordem: "asc" }, select: { clientes: { select: { nome: true, cpf: true, cnpj: true, tipo_cliente: true, estado_civil: true, endereco: true } } } }
    }
  });
  const itens: ItemConferencia[] = [];
  const erro = (texto: string) => itens.push({ nivel: "erro", texto });
  const aviso = (texto: string) => itens.push({ nivel: "aviso", texto });
  const ok = (texto: string) => itens.push({ nivel: "ok", texto });

  if (!t || t.tipo !== "Compra e Venda") {
    erro("Esta transação não é de Compra e Venda.");
    return { itens, erros: 1 };
  }

  const vendedores = t.imoveis?.imoveis_proprietarios.map((v) => v.clientes) ?? [];
  const compradores = t.transacoes_contrapartes.map((v) => v.clientes);
  if (!t.imoveis) erro("A transação não tem imóvel.");
  if (vendedores.length === 0) erro("O imóvel não tem nenhum vendedor (proprietário) cadastrado.");
  if (compradores.length === 0) erro("A transação não tem nenhum comprador (cliente interessado).");
  if (Number(t.valor_transacao) <= 0) erro("O valor da venda não foi informado.");

  const pessoas = [...vendedores.map((c) => ({ ...c, papel: "Vendedor" })), ...compradores.map((c) => ({ ...c, papel: "Comprador" }))];
  for (const c of pessoas) {
    if (vazio(c.cpf) && vazio(c.cnpj)) erro(`${c.papel} ${c.nome}: falta CPF/CNPJ.`);
    if (c.tipo_cliente !== "Pessoa Jurídica" && vazio(c.estado_civil)) aviso(`${c.papel} ${c.nome}: falta o estado civil (muda a qualificação e a assinatura do cônjuge).`);
    if (vazio(c.endereco)) aviso(`${c.papel} ${c.nome}: falta o endereço.`);
  }

  if (t.imoveis && vazio(t.imoveis.endereco)) aviso("O imóvel está sem endereço.");
  if (t.imoveis && vazio(t.imoveis.matricula) && vazio(t.imoveis.inscricao)) aviso("O imóvel está sem matrícula e sem inscrição municipal.");

  const condicoes = t.condicoes_pagamento;
  if (condicoes.length === 0) aviso("Não há condições de pagamento cadastradas (entrada, saldo, financiamento).");
  else {
    const soma = condicoes.reduce((s, c) => s + Number(c.valor), 0);
    const dif = Number(t.valor_transacao) - soma;
    if (Math.abs(dif) > 0.01) aviso(`As condições de pagamento somam ${formatMoeda(soma)}, ${dif > 0 ? "faltam" : "sobram"} ${formatMoeda(Math.abs(dif))} em relação ao valor da venda.`);
  }

  const v1 = vendedores[0];
  if (v1 && vazio(v1.pix) && (vazio(v1.conta) || vazio(v1.agencia) || !v1.banco_id)) aviso(`O vendedor ${v1.nome} está sem dados bancários completos (o contrato usa os do primeiro vendedor).`);
  if (!t.corretor_proprietario_id && !t.corretor_contraparte_id) aviso("Nenhum corretor foi definido na transação (o bloco de honorários sai sem corretor).");
  if (Number(t.porc_honorario ?? 0) <= 0) aviso("O percentual de honorário está zerado.");
  if (vazio(t.chave)) aviso("Falta informar o momento de entrega das chaves (cláusula 14).");
  if (vendedores.length > 1) aviso("Há mais de um vendedor: os dados bancários do contrato usam só o primeiro.");

  const erros = itens.filter((i) => i.nivel === "erro").length;
  if (itens.length === 0 || (erros === 0 && itens.every((i) => i.nivel !== "aviso"))) ok("Tudo conferido: nenhum ponto de atenção.");
  return { itens, erros };
}

// Locação, com ou sem administração.
async function conferirLocacao(transacaoId: string, comAdm: boolean): Promise<{ itens: ItemConferencia[]; erros: number }> {
  const pessoa = { select: { clientes: { select: { nome: true, cpf: true, cnpj: true, tipo_cliente: true, estado_civil: true, endereco: true, email: true } } }, orderBy: { ordem: "asc" as const } };
  const t = await prisma.transacoes.findUnique({
    where: { id: transacaoId },
    select: {
      valor_transacao: true,
      prazo_contrato_meses: true,
      dia_vencimento: true,
      forma_pagamento: true,
      finalidade_locacao: true,
      garantia: true,
      valor_caucao: true,
      data_assinatura: true,
      adm_imoveis: { select: { uc_energisa: true, uc_caerd: true } },
      imoveis: { select: { endereco: true, inscricao: true, matricula: true, imoveis_proprietarios: pessoa } },
      transacoes_contrapartes: pessoa
    }
  });
  const itens: ItemConferencia[] = [];
  const erro = (texto: string) => itens.push({ nivel: "erro", texto });
  const aviso = (texto: string) => itens.push({ nivel: "aviso", texto });
  if (!t) return { itens: [{ nivel: "erro", texto: "Transação não encontrada." }], erros: 1 };

  const locadores = t.imoveis?.imoveis_proprietarios.map((v) => v.clientes) ?? [];
  const locatarios = t.transacoes_contrapartes.map((v) => v.clientes);
  if (!t.imoveis) erro("A transação não tem imóvel.");
  if (!locadores.length) erro("O imóvel não tem nenhum locador (proprietário) cadastrado.");
  if (!locatarios.length) erro("A transação não tem nenhum locatário (cliente interessado).");
  if (Number(t.valor_transacao) <= 0) erro("O valor do aluguel não foi informado.");
  if (!t.prazo_contrato_meses) erro("Informe o prazo da locação em meses.");
  if (!t.dia_vencimento) erro("Informe o dia de vencimento do aluguel.");

  for (const c of [...locadores.map((c) => ({ ...c, papel: "Locador" })), ...locatarios.map((c) => ({ ...c, papel: "Locatário" }))]) {
    if (vazio(c.cpf) && vazio(c.cnpj)) erro(`${c.papel} ${c.nome}: falta CPF/CNPJ.`);
    if (c.tipo_cliente !== "Pessoa Jurídica" && vazio(c.estado_civil)) aviso(`${c.papel} ${c.nome}: falta o estado civil.`);
    if (vazio(c.endereco)) aviso(`${c.papel} ${c.nome}: falta o endereço.`);
    if (vazio(c.email)) aviso(`${c.papel} ${c.nome}: falta o e-mail.`);
  }
  if (t.imoveis && vazio(t.imoveis.endereco)) aviso("O imóvel está sem endereço.");
  if (t.imoveis && vazio(t.imoveis.matricula) && vazio(t.imoveis.inscricao)) aviso("O imóvel está sem matrícula e sem inscrição municipal.");
  if (vazio(t.garantia)) aviso("A garantia da locação não foi informada.");
  else if (/cau[cç]/i.test(t.garantia!) && !Number(t.valor_caucao ?? 0)) aviso("A garantia é caução, mas o valor da caução está em branco.");
  if (vazio(t.forma_pagamento)) aviso("A forma de pagamento não foi informada.");
  if (vazio(t.finalidade_locacao)) aviso("A finalidade da locação (residencial ou comercial) não foi informada.");
  if (t.garantia && /fiador/i.test(t.garantia)) aviso("A garantia é fiador, e o modelo não tem os dados dele: inclua em “Editar texto” (e, no envio para assinatura, em “+ Pessoa”, como Fiador).");
  if (comAdm) {
    if (!t.data_assinatura) aviso("A transação está sem Data de assinatura (é o início da locação): Início e Término saem em branco, e a Clicksign não aceita o envio assim.");
    if (!t.adm_imoveis) aviso("A transação não está vinculada a uma administração: os medidores de energia e água saem em branco.");
    else if (vazio(t.adm_imoveis.uc_energisa)) aviso("A administração está sem o número da UC de energia.");
  } else {
    aviso("Campo 13 do modelo tem texto fixo (descrição de um imóvel e condição de 12 meses): confira em “Editar texto”.");
    aviso("Os medidores de energia e água saem em branco na locação sem administração: preencha em “Editar texto”.");
  }

  return { itens, erros: itens.filter((i) => i.nivel === "erro").length };
}

export async function conferirContrato(modelo: ModeloContrato, transacaoId: string) {
  return modelo === "compra_venda" ? conferirCompraVenda(transacaoId) : conferirLocacao(transacaoId, modelo === "locacao_com_adm");
}
