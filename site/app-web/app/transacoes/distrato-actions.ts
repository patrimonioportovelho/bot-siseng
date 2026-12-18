"use server";

import { revalidatePath } from "next/cache";
import { requireEdicao } from "@/lib/auth";
import { decidirDistrato, type Resultado } from "@/lib/transacoes/distrato";

// O administrativo aceita ou recusa o pedido de distrato feito pelo corretor.
export async function decidirDistratoAction(transacaoId: string, aceitar: boolean, resposta: string): Promise<Resultado> {
  const sessao = await requireEdicao("compra_venda");
  const r = await decidirDistrato({ transacaoId, parceiroId: sessao.parceiroId, aceitar, resposta });
  if (r.ok) {
    revalidatePath(`/transacoes/${transacaoId}`);
    revalidatePath("/transacoes/venda");
    revalidatePath("/portal/compra-venda");
    revalidatePath("/dashboard");
  }
  return r;
}
