import type { Prisma } from "@prisma/client";

// Filtro que tira das listas o cliente excluído (arquivado). NULL em status_cadastro conta como "não excluído".
export const NAO_EXCLUIDO: Prisma.clientesWhereInput = { OR: [{ status_cadastro: null }, { status_cadastro: { not: "Arquivado" } }] };
