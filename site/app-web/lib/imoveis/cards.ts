import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ehNovo } from "@/lib/novo";
import { ORIGEM_CARGA_ILIST, ORIGEM_EXTERNO } from "@/lib/imoveis/externo";
import { VINCULOS_DA_SITUACAO, situacaoDoImovel, anuncioAtivo } from "@/lib/imoveis/situacao";
import type { CardImovel } from "@/components/imoveis-quadro";

export async function cardsDeImovel(where: Prisma.imoveisWhereInput): Promise<CardImovel[]> {
  const imoveis = await prisma.imoveis.findMany({
    where,
    orderBy: { created_at: "desc" },
    select: {
      id: true,
      id_legado: true,
      endereco: true,
      rua: true,
      n_predial: true,
      bairro: true,
      tipo_imovel: true,
      valor_venda: true,
      created_at: true,
      origem: true,
      anuncio_id: true,
      anuncio_contrato: true,
      anuncio_validade: true,
      parceiros: { select: { nome: true } },
      imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: { nome: true } } } },
      ...VINCULOS_DA_SITUACAO
    }
  });

  return imoveis.map((i) => ({
    id: i.id,
    coluna: situacaoDoImovel(i),
    codigo: i.id_legado ?? i.anuncio_id ?? i.id.slice(0, 8),
    endereco: i.endereco || [i.rua, i.n_predial].filter(Boolean).join(", ") || "Imóvel sem endereço",
    bairro: i.bairro,
    tipo: i.tipo_imovel,
    proprietario: i.imoveis_proprietarios[0]?.clientes.nome ?? null,
    outrosProprietarios: Math.max(0, i.imoveis_proprietarios.length - 1),
    corretor: i.parceiros?.nome ?? null,
    valor: i.valor_venda === null ? null : Number(i.valor_venda),
    anuncioId: i.anuncio_id,
    exclusivo: i.anuncio_contrato === "Com Representação" && anuncioAtivo(i),
    externo: i.origem === ORIGEM_EXTERNO,
    // os anúncios trazidos de uma vez não são novidade
    novo: i.origem !== ORIGEM_CARGA_ILIST && ehNovo(i.created_at)
  }));
}
