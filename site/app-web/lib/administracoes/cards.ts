import { prisma } from "@/lib/prisma";
import { ehNovo } from "@/lib/novo";
import type { CardAdministracao } from "@/components/administracoes-kanban";
import type { Prisma } from "@prisma/client";

// Cards do quadro de Administrações, iguais no administrativo e no portal (muda só o filtro).
export async function cardsDeAdministracao(where: Prisma.adm_imoveisWhereInput): Promise<CardAdministracao[]> {
  const administracoes = await prisma.adm_imoveis.findMany({
    where,
    orderBy: { created_at: "desc" },
    select: {
      id: true,
      id_legado: true,
      status: true,
      valor_transacao: true,
      created_at: true,
      clientes: { select: { nome: true } },
      parceiros: { select: { nome: true } },
      imoveis: { select: { endereco: true, _count: { select: { imoveis_proprietarios: true } } } }
    }
  });
  return administracoes.map((a) => ({
    id: a.id,
    coluna: a.status,
    codigo: a.id_legado ?? a.id,
    endereco: a.imoveis?.endereco ?? "Imóvel sem endereço",
    proprietario: a.clientes?.nome ?? null,
    outrosProprietarios: Math.max(0, (a.imoveis?._count.imoveis_proprietarios ?? 0) - 1),
    corretor: a.parceiros?.nome ?? null,
    valor: a.valor_transacao === null ? null : Number(a.valor_transacao),
    nova: ehNovo(a.created_at)
  }));
}
