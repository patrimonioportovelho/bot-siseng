// VGC (Valor Geral de Comissão): o honorário que de fato ENTROU. Conta o Recebimento de honorário (categoria do contrato:
// "Compra e venda" ou "Locações") que o Financeiro marcou como pago, no mês da data do pagamento. Venda assinada que ainda não foi
// paga não entra; venda distratada entra se o honorário foi recebido (a devolução, se houver, é um lançamento à parte).
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { whereLojaFiltroMovimentacao } from "@/lib/lojas/filtro";
import { CATEGORIA_HONORARIO_COMPRA_VENDA, CATEGORIA_HONORARIO_LOCACAO } from "@/lib/financeiro/honorario-lancado";

export type RecebimentoDeHonorario = {
  valor: number;
  dataPagamento: Date | null;
  tipo: string | null; // tipo da transação ligada
  temParceria: boolean;
  porcParceria: number;
  corretorProprietarioId: string | null;
  corretorContraparteId: string | null;
  porcCorretorProprietario: number;
  porcCorretorContraparte: number;
};

export type FiltroVgc = {
  // seletor de lojas do Dashboard
  lojas?: string[];
  // loja escolhida numa meta
  lojaId?: string | null;
  // só a parte deste corretor (qualquer lado da transação)
  parceiroId?: string | null;
};

export async function buscarRecebimentosDeHonorario(inicio: Date, fimExclusivo: Date, filtro: FiltroVgc = {}): Promise<RecebimentoDeHonorario[]> {
  const transacoes: Prisma.transacoesWhereInput = {
    ...(filtro.lojaId ? { loja_id: filtro.lojaId } : {}),
    ...(filtro.parceiroId ? { OR: [{ corretor_proprietario_id: filtro.parceiroId }, { corretor_contraparte_id: filtro.parceiroId }] } : {})
  };
  const where: Prisma.movimentacoesWhereInput = {
    tipo: "Recebimento",
    pago: true,
    data_pagamento: { gte: inicio, lt: fimExclusivo },
    categorias_financeiras: { tipo: "Recebimento", nome: { in: [CATEGORIA_HONORARIO_COMPRA_VENDA, CATEGORIA_HONORARIO_LOCACAO] } },
    ...(filtro.lojas ? whereLojaFiltroMovimentacao(filtro.lojas) : {}),
    ...(Object.keys(transacoes).length > 0 ? { transacoes: { is: transacoes } } : {})
  };
  const linhas = await prisma.movimentacoes.findMany({
    where,
    select: {
      valor: true,
      data_pagamento: true,
      transacoes: {
        select: {
          tipo: true,
          tem_parceria: true,
          porc_parceria: true,
          corretor_proprietario_id: true,
          corretor_contraparte_id: true,
          porc_corretor_proprietario: true,
          porc_corretor_contraparte: true
        }
      }
    }
  });
  return linhas.map((m) => ({
    valor: Number(m.valor),
    dataPagamento: m.data_pagamento,
    tipo: m.transacoes?.tipo ?? null,
    temParceria: !!m.transacoes?.tem_parceria,
    porcParceria: Number(m.transacoes?.porc_parceria ?? 0),
    corretorProprietarioId: m.transacoes?.corretor_proprietario_id ?? null,
    corretorContraparteId: m.transacoes?.corretor_contraparte_id ?? null,
    porcCorretorProprietario: Number(m.transacoes?.porc_corretor_proprietario ?? 0),
    porcCorretorContraparte: Number(m.transacoes?.porc_corretor_contraparte ?? 0)
  }));
}

export type TotalVgc = { bruto: number; liquido: number; quantidade: number };

const centavos = (v: number) => Math.round(v * 100) / 100;

// bruto = o que entrou; líquido = sem a parte do parceiro externo (quando há parceria). Com parceiroId, só a fração dele em cada
// transação (soma os dois lados se ele participou dos dois).
export function somarVgc(linhas: RecebimentoDeHonorario[], parceiroId?: string | null): TotalVgc {
  let bruto = 0;
  let liquido = 0;
  for (const r of linhas) {
    const semParceria = r.temParceria ? r.valor * (1 - r.porcParceria) : r.valor;
    if (!parceiroId) {
      bruto += r.valor;
      liquido += semParceria;
      continue;
    }
    const fracao =
      (r.corretorProprietarioId === parceiroId ? r.porcCorretorProprietario : 0) + (r.corretorContraparteId === parceiroId ? r.porcCorretorContraparte : 0);
    bruto += r.valor * fracao;
    liquido += semParceria * fracao;
  }
  return { bruto: centavos(bruto), liquido: centavos(liquido), quantidade: linhas.length };
}
