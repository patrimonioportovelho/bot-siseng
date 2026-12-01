import { prisma } from "@/lib/prisma";
import { formatMoeda } from "@/lib/format";

// Conferência assistida do contrato de Compra e Venda: o que está faltando ou estranho nos dados da transação antes de
// gerar. "erro" impede gerar minuta e contrato; "aviso" só chama atenção (dá para seguir).
export type ItemConferencia = { nivel: "erro" | "aviso" | "ok"; texto: string };

const vazio = (v: string | null | undefined) => !v || !v.trim();

export async function conferirContratoCV(transacaoId: string): Promise<{ itens: ItemConferencia[]; erros: number }> {
  const t = await prisma.transacoes.findUnique({
    where: { id: transacaoId },
    select: {
      tipo: true,
      valor_transacao: true,
      chave: true,
      data_assinatura: true,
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
  if (!t.data_assinatura) aviso("A data de assinatura ainda não foi informada: o contrato sairá com a data do dia em que for gerado.");
  if (vendedores.length > 1) aviso("Há mais de um vendedor: os dados bancários do contrato usam só o primeiro.");

  const erros = itens.filter((i) => i.nivel === "erro").length;
  if (itens.length === 0 || (erros === 0 && itens.every((i) => i.nivel !== "aviso"))) ok("Tudo conferido: nenhum ponto de atenção.");
  return { itens, erros };
}
