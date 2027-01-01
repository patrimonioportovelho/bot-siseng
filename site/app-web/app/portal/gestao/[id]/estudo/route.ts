import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getPortalSession } from "@/lib/portal-auth";
import { logAlteracaoPortal } from "@/lib/auth";
import { montarEstudoPdf, respostaPdf } from "@/lib/acm/relatorio";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// PDF do estudo de mercado pelo portal: só o corretor dono da etiqueta.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await getPortalSession();
  const { id } = await params;
  if (!sessao || !/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Sem permissão.", { status: 403 });
  const gestao = await prisma.gestoes.findFirst({ where: { id, parceiro_id: sessao.parceiroId, excluido: false }, select: { id: true } });
  if (!gestao) return new NextResponse("Este imóvel não é do seu cadastro.", { status: 404 });

  const r = await montarEstudoPdf(id, { parceiroId: sessao.parceiroId, admin: false });
  if ("erro" in r) return new NextResponse(r.erro, { status: 422, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  await logAlteracaoPortal({ parceiroId: sessao.parceiroId, entidadeTipo: "gestoes", entidadeId: id, acao: "estudo_mercado" });
  return respostaPdf(r.arquivo, r.nome);
}
