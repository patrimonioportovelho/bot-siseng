import { NextResponse, type NextRequest } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, podeVerRotaDoMenu } from "@/lib/acessos";
import { carregarTemplate } from "@/lib/documentos/gerar";
import { descreverPeriodo, resumoDoPeriodo } from "@/lib/financeiro/demonstrativo";
import { carregarRepasses } from "@/lib/financeiro/demonstrativo-dados";
import { gerarRelatorioPdf, gerarRelatorioXlsx } from "@/lib/financeiro/relatorio-repasses";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await getAdminSession();
  if (!sessao || !podeVerRotaDoMenu(acessosDaSessao(sessao), "/transacoes/locacao")) {
    return new NextResponse("Sem permissão.", { status: 403 });
  }

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Locação inválida.", { status: 404 });
  const dados = await carregarRepasses(id);
  if (!dados) return new NextResponse("O relatório é emitido só para locações.", { status: 404 });

  const mes = (nome: string) => {
    const v = req.nextUrl.searchParams.get(nome) ?? "";
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : "";
  };
  const periodo = { de: mes("de"), ate: mes("ate") };
  if (!resumoDoPeriodo(dados.repasses, periodo, dados.emissao.toISOString().slice(0, 10)).pagos.length) {
    return new NextResponse("Não há repasse pago neste período.", { status: 404 });
  }

  const excel = req.nextUrl.searchParams.get("formato") === "xlsx";
  const modelo = await carregarTemplate("contrato_locacao.docx"); // de onde vem o cabeçalho padrão
  const arquivo = excel ? gerarRelatorioXlsx(dados, periodo, modelo) : await gerarRelatorioPdf(dados, periodo, modelo);

  const nome = `Relatorio de Repasses - ${dados.locacao.locador} - ${descreverPeriodo(periodo).replace(/\//g, "-")}.${excel ? "xlsx" : "pdf"}`;
  const simples = nome.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\/]/g, "");

  return new NextResponse(new Uint8Array(arquivo), {
    headers: {
      "Content-Type": excel ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
      "Content-Disposition": `${excel ? "attachment" : "inline"}; filename="${simples}"; filename*=UTF-8''${encodeURIComponent(nome)}`,
      "Cache-Control": "private, no-store"
    }
  });
}
