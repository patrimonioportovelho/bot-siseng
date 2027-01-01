import { NextResponse, type NextRequest } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, podeVerRotaDoMenu } from "@/lib/acessos";
import { carregarTemplate } from "@/lib/documentos/gerar";
import { carregarInformes } from "@/lib/financeiro/informe";
import { gerarInformePdf } from "@/lib/financeiro/informe-pdf";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessao = await getAdminSession();
  if (!sessao || !podeVerRotaDoMenu(acessosDaSessao(sessao), "/financeiro")) {
    return new NextResponse("Sem permissão.", { status: 403 });
  }
  const ano = Number(req.nextUrl.searchParams.get("ano"));
  if (!Number.isInteger(ano) || ano < 2020 || ano > 2100) return new NextResponse("Ano inválido.", { status: 400 });

  const informe = (await carregarInformes(ano)).find((i) => i.locador.id === req.nextUrl.searchParams.get("cliente"));
  if (!informe) return new NextResponse("Sem aluguéis recebidos para este proprietário no ano.", { status: 404 });
  if (informe.impedimento) return new NextResponse(informe.impedimento, { status: 409 });

  const arquivo = await gerarInformePdf(informe, ano, await carregarTemplate("contrato_locacao.docx"));
  const nome = `Informe de Rendimentos ${ano} - ${informe.locador.nome}.pdf`;
  const simples = nome.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\/]/g, "");
  return new NextResponse(new Uint8Array(arquivo), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${simples}"; filename*=UTF-8''${encodeURIComponent(nome)}`,
      "Cache-Control": "private, no-store"
    }
  });
}
