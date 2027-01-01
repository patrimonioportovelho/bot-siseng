import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { carregarTemplate } from "@/lib/documentos/gerar";
import { baixarFoto } from "@/lib/acm/servidor";
import { carregarEstudo } from "@/lib/acm/dados";
import { calcular } from "@/lib/acm/calculo";
import { gerarEstudoPdf } from "@/lib/acm/pdf";

// foto do corretor (endereço público do armazenamento do sistema) em JPEG pequeno
async function fotoDoCorretor(url: string | null): Promise<Buffer | null> {
  const base = process.env.SUPABASE_URL;
  if (!url || !base || !url.startsWith(`${base}/storage/`)) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
    return r.ok ? await sharp(Buffer.from(await r.arrayBuffer())).rotate().resize(420, 420, { fit: "cover", position: "top" }).flatten({ background: "#000e35" }).jpeg({ quality: 80 }).toBuffer() : null;
  } catch {
    return null;
  }
}

export async function montarEstudoPdf(gestaoId: string, quem: { parceiroId: string; admin: boolean }): Promise<{ arquivo: Uint8Array; nome: string } | { erro: string }> {
  const [tela, gestao] = await Promise.all([
    carregarEstudo(gestaoId, quem),
    prisma.gestoes.findUnique({ where: { id: gestaoId }, select: { valor_venda: true, clientes: { select: { nome: true } }, imoveis: { select: { foto_caminho: true } } } })
  ]);
  if (!tela || !gestao) return { erro: "Estudo não encontrado." };
  if (!tela.amostras.length) return { erro: "Inclua pelo menos uma amostra antes de gerar o PDF." };
  const area = tela.base === "construida" ? tela.imovel.area_construida : tela.imovel.area_total;
  if (!area) return { erro: `Informe a ${tela.base === "construida" ? "área construída" : "área total"} do imóvel avaliado.` };
  const { sugestoes, usadas } = calcular({ amostras: tela.amostras, base: tela.base, area, pct: tela.pct, valor: tela.valor, mostrar: tela.mostrar });
  if (!usadas) return { erro: "Nenhuma amostra tem a área usada no cálculo." };

  const corretor =
    tela.apresentar_como === "corretor" && tela.apresentar_parceiro_id
      ? await prisma.parceiros.findUnique({ where: { id: tela.apresentar_parceiro_id }, select: { nome: true, funcao: true, creci: true, telefone: true, email: true, foto_url: true } })
      : null;
  const amostras = await Promise.all(tela.amostras.map(async (a) => ({ ...a, tipo: a.tipo_imovel, foto: await baixarFoto(a.foto_caminho) })));

  const arquivo = await gerarEstudoPdf(
    {
      imovel: { ...tela.imovel, foto: await baixarFoto(gestao.imoveis.foto_caminho), proprietario: gestao.clientes.nome, valorPretendido: gestao.valor_venda ? Number(gestao.valor_venda) : null },
      base: tela.base,
      sugestoes,
      amostras,
      conclusao: tela.conclusao,
      corretor: corretor ? { ...corretor, foto: await fotoDoCorretor(corretor.foto_url) } : null,
      emissao: new Date()
    },
    await carregarTemplate("contrato_gestao.docx") // de onde vêm o balão e a marca
  );
  return { arquivo, nome: `Estudo de Mercado - ${tela.imovel.endereco}.pdf`.replace(/[\\/:*?"<>|]/g, "-") };
}

export function respostaPdf(arquivo: Uint8Array, nome: string) {
  const simples = nome.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "");
  return new Response(Buffer.from(arquivo), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${simples}"; filename*=UTF-8''${encodeURIComponent(nome)}`, "Cache-Control": "private, no-store" }
  });
}
