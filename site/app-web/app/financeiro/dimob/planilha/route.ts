import { NextResponse, type NextRequest } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, podeVerRotaDoMenu } from "@/lib/acessos";
import { carregarTemplate } from "@/lib/documentos/gerar";
import { carregarDimob } from "@/lib/financeiro/dimob";
import { gerarDimobXlsx } from "@/lib/financeiro/dimob-xlsx";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessao = await getAdminSession();
  if (!sessao || !podeVerRotaDoMenu(acessosDaSessao(sessao), "/financeiro")) {
    return new NextResponse("Sem permissão.", { status: 403 });
  }
  const ano = Number(req.nextUrl.searchParams.get("ano"));
  if (!Number.isInteger(ano) || ano < 2020 || ano > 2100) return new NextResponse("Ano inválido.", { status: 400 });

  const arquivo = gerarDimobXlsx(await carregarDimob(ano), await carregarTemplate("contrato_locacao.docx"));
  const nome = `Conferencia DIMOB ${ano}.xlsx`;
  return new NextResponse(new Uint8Array(arquivo), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nome}"`,
      "Cache-Control": "private, no-store"
    }
  });
}
