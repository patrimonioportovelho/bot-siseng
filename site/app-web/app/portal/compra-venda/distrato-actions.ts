"use server";

import { revalidatePath } from "next/cache";
import { requirePortalSession } from "@/lib/portal-auth";
import { solicitarDistrato, cancelarPedidoDistrato, type Resultado } from "@/lib/transacoes/distrato";

function atualizarTelas(transacaoId: string) {
  revalidatePath("/portal/compra-venda");
  revalidatePath("/transacoes/venda");
  revalidatePath(`/transacoes/${transacaoId}`);
  revalidatePath("/dashboard");
}

// O corretor pede o distrato de um negócio dele, descrevendo as condições combinadas.
export async function solicitarDistratoAction(transacaoId: string, condicoes: string): Promise<Resultado> {
  const sessao = await requirePortalSession();
  const r = await solicitarDistrato({ transacaoId, parceiroId: sessao.parceiroId, condicoes });
  if (r.ok) atualizarTelas(transacaoId);
  return r;
}

// Desiste do pedido enquanto o administrativo ainda não decidiu.
export async function cancelarPedidoDistratoAction(transacaoId: string): Promise<Resultado> {
  const sessao = await requirePortalSession();
  const r = await cancelarPedidoDistrato({ transacaoId, parceiroId: sessao.parceiroId });
  if (r.ok) atualizarTelas(transacaoId);
  return r;
}
