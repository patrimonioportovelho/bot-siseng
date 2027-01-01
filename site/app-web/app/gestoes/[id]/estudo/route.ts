import { NextResponse } from "next/server";
import { getAdminSession, logAlteracao } from "@/lib/auth";
import { montarEstudoPdf, respostaPdf } from "@/lib/acm/relatorio";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// PDF do estudo de mercado pelo administrativo.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await getAdminSession();
  const { id } = await params;
  if (!sessao || !/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Sem permissão.", { status: 403 });
  const r = await montarEstudoPdf(id, { parceiroId: sessao.parceiroId, admin: true });
  if ("erro" in r) return new NextResponse(r.erro, { status: 422, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  await logAlteracao({ entidadeTipo: "gestoes", entidadeId: id, acao: "estudo_mercado" });
  return respostaPdf(r.arquivo, r.nome);
}
