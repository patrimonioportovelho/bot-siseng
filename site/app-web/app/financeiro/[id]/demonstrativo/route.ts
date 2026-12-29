import { NextResponse, type NextRequest } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, podeVerRotaDoMenu } from "@/lib/acessos";
import { carregarTemplate } from "@/lib/documentos/gerar";
import { mesPorExtenso, mesmoValor, totais } from "@/lib/financeiro/demonstrativo";
import { carregarDemonstrativo } from "@/lib/financeiro/demonstrativo-dados";
import { gerarDemonstrativoPdf } from "@/lib/financeiro/demonstrativo-pdf";
import { gerarDemonstrativoXlsx } from "@/lib/financeiro/demonstrativo-xlsx";

export const dynamic = "force-dynamic";

// Modelo de onde vem o cabeçalho padrão (faixa azul e logo).
const MODELO_CABECALHO = "contrato_locacao.docx";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await getAdminSession();
  if (!sessao || !podeVerRotaDoMenu(acessosDaSessao(sessao), "/financeiro")) {
    return new NextResponse("Sem permissão.", { status: 403 });
  }

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Lançamento inválido.", { status: 404 });
  const dados = await carregarDemonstrativo(id);
  if (!dados || !dados.repasseLocacao || !dados.locacao) {
    return new NextResponse("O demonstrativo é emitido só para repasse de locação.", { status: 404 });
  }
  if (!mesmoValor(totais(dados.composicao.itens).liquido, dados.valorLancamento)) {
    return new NextResponse("A composição não fecha com o valor do lançamento. Ajuste e salve antes de baixar.", { status: 409 });
  }

  const excel = req.nextUrl.searchParams.get("formato") === "xlsx";
  const modelo = await carregarTemplate(MODELO_CABECALHO);
  const arquivo = excel ? gerarDemonstrativoXlsx(dados, modelo) : await gerarDemonstrativoPdf(dados, modelo);

  const nome = `Demonstrativo de Repasse - ${dados.locacao.locador} - ${mesPorExtenso(dados.composicao.referencia).replace("/", "-")}.${excel ? "xlsx" : "pdf"}`;
  const simples = nome.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\/]/g, "");

  return new NextResponse(new Uint8Array(arquivo), {
    headers: {
      "Content-Type": excel ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
      "Content-Disposition": `${excel ? "attachment" : "inline"}; filename="${simples}"; filename*=UTF-8''${encodeURIComponent(nome)}`,
      "Cache-Control": "private, no-store"
    }
  });
}
