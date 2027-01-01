import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { Pagination } from "@/components/pagination";
import { prisma } from "@/lib/prisma";
import { formatMoeda } from "@/lib/format";
import { lojasSelecionadas, whereLojaFiltro } from "@/lib/lojas/filtro";
import { ORIGEM_EXTERNO } from "@/lib/imoveis/externo";
import { ImoveisQuadro } from "@/components/imoveis-quadro";
import { cardsDeImovel } from "@/lib/imoveis/cards";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function ImoveisPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string; page?: string; excluido?: string; externos?: string; vista?: string }>;
}) {
  const { q, page: pageParam, excluido, externos, vista } = await searchParams;
  // o quadro é o padrão; a lista continua disponível
  const emLista = vista === "lista";
  const soExternos = externos === "1";
  const termo = (q ?? "").trim();
  const page = Math.max(1, Number(pageParam ?? "1") || 1);
  const lojasFiltro = await lojasSelecionadas();

  if (!emLista) {
    const cards = await cardsDeImovel({ excluido: false, AND: [whereLojaFiltro(lojasFiltro)] });
    return (
      <div>
        <Topbar />
        {excluido === "1" && <AvisoApagado />}
        <Cabecalho titulo={`Imóveis (${cards.length})`} emLista={false} />
        <ImoveisQuadro cards={cards} buscaInicial={termo} externosInicial={soExternos} />
      </div>
    );
  }

  const where = {
    excluido: false,
    ...(soExternos ? { origem: ORIGEM_EXTERNO } : {}),
    // Filtro de Loja (seletor no Topbar) — imóvel sem loja definida
    // (cadastro anterior a 01/08/2026) continua aparecendo em qualquer filtro.
    AND: [
      whereLojaFiltro(lojasFiltro),
      ...(termo
        ? [
            {
              OR: [
                { endereco: { contains: termo, mode: "insensitive" as const } },
                { bairro: { contains: termo, mode: "insensitive" as const } },
                { parceiros: { nome: { contains: termo, mode: "insensitive" as const } } },
                { rua: { contains: termo, mode: "insensitive" as const } },
                {
                  imoveis_proprietarios: {
                    some: { clientes: { nome: { contains: termo, mode: "insensitive" as const } } }
                  }
                }
              ]
            }
          ]
        : [])
    ]
  };

  const [imoveis, total] = await Promise.all([
    prisma.imoveis.findMany({
      where,
      orderBy: { created_at: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        parceiros: true,
        imoveis_proprietarios: { include: { clientes: true }, orderBy: { ordem: "asc" } }
      }
    }),
    prisma.imoveis.count({ where })
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <Topbar />

      {excluido === "1" && <AvisoApagado />}

      <Cabecalho titulo={`Imóveis (${total})`} emLista />

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="flex items-center justify-end mb-3 flex-wrap gap-2">
          <div className="flex gap-2 flex-wrap">
            <form className="flex gap-2 flex-wrap">
              <input type="hidden" name="vista" value="lista" />
              {soExternos && <input type="hidden" name="externos" value="1" />}
              <input
                type="text"
                name="q"
                defaultValue={termo}
                placeholder="Buscar por endereço, bairro, cliente ou corretor..."
                className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full sm:w-64 outline-none focus:border-primary"
              />
              <button type="submit" className="text-xs bg-white border border-gray-300 text-gray-600 rounded-lg px-3 py-1.5">
                Buscar
              </button>
            </form>
            <Link
              href={soExternos ? "/imoveis?vista=lista" : "/imoveis?vista=lista&externos=1"}
              title="Imóveis de fora, que entraram por propostas"
              className={`text-xs rounded-lg px-3 py-1.5 font-semibold border whitespace-nowrap ${soExternos ? "bg-gray-800 text-white border-gray-800" : "bg-white border-gray-300 text-gray-600"}`}
            >
              {soExternos ? "✓ Externos" : "Externos"}
            </Link>
          </div>
        </div>

        <div className="hidden md:grid md:grid-cols-[0.8fr_2.6fr_2fr_1fr_auto] gap-3 px-3 py-1.5 text-[11px] text-gray-400 border-b border-gray-100">
          <span>Id imóvel</span>
          <span>Endereço</span>
          <span>Cliente (proprietário) / Parceiro</span>
          <span className="text-right">Venda / Avaliação</span>
          <span></span>
        </div>
        <div className="flex flex-col">
          {imoveis.map((i) => {
            const parceiroNome = i.parceiros?.nome ?? null;
            const proprietarios = i.imoveis_proprietarios;
            const primeiroProprietario = proprietarios[0]?.clientes.nome ?? "—";
            const outrosProprietarios = proprietarios.length > 1 ? ` +${proprietarios.length - 1}` : "";
            const endereco = i.endereco || [i.rua, i.n_predial].filter(Boolean).join(", ") || "Sem endereço";
            return (
              <Link
                key={i.id}
                href={`/imoveis/${i.id}`}
                className="grid grid-cols-1 gap-0.5 md:grid-cols-[0.8fr_2.6fr_2fr_1fr_auto] md:gap-3 md:items-center px-3 py-2.5 rounded-lg hover:bg-gray-50 transition-colors"
              >
                <span className="text-xs text-gray-500 truncate">{i.id_legado ?? i.anuncio_id ?? i.id.slice(0, 8)}</span>
                <span className="text-xs font-medium text-gray-800 line-clamp-2" title={endereco}>
                  {endereco}
                </span>
                <span className="text-xs truncate">
                  {i.origem === ORIGEM_EXTERNO && (
                    <span className="text-[10px] font-semibold rounded-full border border-amber-300 bg-amber-50 text-amber-700 px-1.5 py-0.5 mr-1.5">Externo</span>
                  )}
                  <span className="text-gray-700">{`${primeiroProprietario}${outrosProprietarios}`}</span>
                  <span className="text-gray-400"> · {parceiroNome ?? "sem parceiro"}</span>
                </span>
                <span className="text-xs text-right text-gray-600">
                  <span className="block">{i.valor_venda != null ? formatMoeda(i.valor_venda) : "—"}</span>
                  <span className="block text-gray-400">
                    {i.valor_avaliacao != null ? formatMoeda(i.valor_avaliacao) : "—"}
                  </span>
                </span>
                <span className="text-gray-300 text-xs">›</span>
              </Link>
            );
          })}
          {imoveis.length === 0 && (
            <div className="py-6 text-center text-gray-400 text-xs">Nenhum imóvel encontrado.</div>
          )}
        </div>

        <Pagination page={page} totalPages={totalPages} basePath="/imoveis" q={termo} extraParams={{ vista: "lista", externos: soExternos ? "1" : undefined }} />
      </div>
    </div>
  );
}

function AvisoApagado() {
  return <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2 mb-4">Cadastro apagado com sucesso.</div>;
}

// Título, troca entre quadro e lista, mapa e novo cadastro — iguais nas duas vistas.
function Cabecalho({ titulo, emLista }: { titulo: string; emLista: boolean }) {
  const secundario = "text-xs bg-white border border-gray-300 text-gray-600 rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap";
  return (
    <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
      <div className="text-sm font-bold text-gray-800">{titulo}</div>
      <div className="flex gap-2 flex-wrap">
        <Link href={emLista ? "/imoveis" : "/imoveis?vista=lista"} className={secundario}>
          {emLista ? "Ver em quadro" : "Ver em lista"}
        </Link>
        <Link href="/imoveis/mapa" className={secundario}>
          Mapa
        </Link>
        <Link href="/imoveis/novo" className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap">
          + Adicionar imóvel
        </Link>
      </div>
    </div>
  );
}
