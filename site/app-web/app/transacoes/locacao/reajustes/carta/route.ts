import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, podeVerRotaDoMenu } from "@/lib/acessos";
import { carregarTemplate } from "@/lib/documentos/gerar";
import { carregarLocacao } from "@/lib/locacao/reajustes";
import { gerarCartaReajuste } from "@/lib/locacao/carta-reajuste";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessao = await getAdminSession();
  if (!sessao || !podeVerRotaDoMenu(acessosDaSessao(sessao), "/transacoes/locacao")) {
    return new NextResponse("Sem permissão.", { status: 403 });
  }
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Reajuste inválido.", { status: 404 });
  const registro = await prisma.reajustes_aluguel.findUnique({ where: { id }, select: { transacao_id: true } });
  const t = registro ? await carregarLocacao(registro.transacao_id) : null;
  const arquivo = t ? await gerarCartaReajuste(t, id, await carregarTemplate("contrato_locacao.docx")) : null;
  if (!t || !arquivo) return new NextResponse("Carta não disponível para este registro.", { status: 404 });

  const nome = `Reajuste de aluguel - ${t.clientes_transacoes_cliente_contraparte_idToclientes.nome}.pdf`;
  const simples = nome.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\/]/g, "");
  return new NextResponse(new Uint8Array(arquivo), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${simples}"; filename*=UTF-8''${encodeURIComponent(nome)}`,
      "Cache-Control": "private, no-store"
    }
  });
}
